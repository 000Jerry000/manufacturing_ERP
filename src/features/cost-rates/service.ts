import "server-only";
import { POLICY_COLUMNS } from "@/features/cost-rates/columns";
import type { CostPolicyInput, EmployeeRateInput, ProcessRateInput } from "@/features/cost-rates/schema";
import type { Prisma } from "@/generated/prisma/client";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, formatDate, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";

/**
 * 原価計算の基準と時間単価。適用を始める日ごとに登録し、過去の分は変えない。
 * 過ぎた日からは適用できないため、登録済みの作業実績の原価が、あとから変わることはない。
 */

type Tx = Prisma.TransactionClient;

function assertNotPast(context: ServiceContext, effectiveFrom: string) {
  if (effectiveFrom >= businessToday(nowOf(context))) return;
  const message = "今日以降の日付を入力してください。過ぎた日の原価は変えられません。";
  throw new BusinessError(message, { effectiveFrom: message });
}

function assertFuture(context: ServiceContext, effectiveFrom: Date) {
  if (toIsoDate(effectiveFrom) > businessToday(nowOf(context))) return;
  throw new BusinessError("適用を始めたものは取り消せません。新しい内容を登録してください。");
}

const base = (context: ServiceContext, input: { effectiveFrom: string; notes: string }) => ({
  effectiveFrom: fromIsoDate(input.effectiveFrom),
  notes: input.notes,
  createdById: context.actor?.id,
  createdAt: context.now,
});

type AuditInput = { id: string; label: string; summary: string; changes?: ReturnType<typeof diffDescriptions> };

const audit = (tx: Tx, context: ServiceContext, action: "CREATE" | "DELETE", { id, label, ...entry }: AuditInput) =>
  writeAudit(tx, context, { action, entityType: "costRate", entityId: id, entityLabel: label, ...entry });

export async function addCostPolicy(context: ServiceContext, input: CostPolicyInput) {
  assertNotPast(context, input.effectiveFrom);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cost_policies'))`;
    const data = { ...input, ...base(context, input) };
    const before = await tx.costPolicy.findFirst({
      where: { effectiveFrom: { lte: data.effectiveFrom } },
      orderBy: { effectiveFrom: "desc" },
    });
    // 同じ日から適用するものは、登録し直した内容に置き換える
    await tx.costPolicy.deleteMany({ where: { effectiveFrom: data.effectiveFrom } });
    const row = await tx.costPolicy.create({ data });
    await audit(tx, context, "CREATE", {
      id: row.id,
      label: "原価計算の基準",
      summary: `${formatDate(row.effectiveFrom)}から適用する原価計算の基準を登録しました`,
      changes: diffDescriptions(before ? describe(POLICY_COLUMNS, before) : {}, describe(POLICY_COLUMNS, row)),
    });
  });
}

export async function removeCostPolicy(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const row = await tx.costPolicy.findUnique({ where: { id } });
    if (!row) return;
    assertFuture(context, row.effectiveFrom);
    await tx.costPolicy.delete({ where: { id } });
    await audit(tx, context, "DELETE", {
      id,
      label: "原価計算の基準",
      summary: `${formatDate(row.effectiveFrom)}から適用する予定だった原価計算の基準を取り消しました`,
      changes: removedDescription(describe(POLICY_COLUMNS, row)),
    });
  });
}

const rateText = (value: { toString(): string } | undefined) => (value ? `${formatDecimal(value)}円/時` : "");

const describeProcessRate = (row: { laborRate: Prisma.Decimal; overheadRate: Prisma.Decimal }) => ({
  労務費の単価: rateText(row.laborRate),
  経費の単価: rateText(row.overheadRate),
});

export async function addProcessRate(context: ServiceContext, input: ProcessRateInput) {
  assertNotPast(context, input.effectiveFrom);
  await db.$transaction(async (tx) => {
    await lockRow(tx, "processes", input.processId);
    const process = await tx.process.findUniqueOrThrow({ where: { id: input.processId } });
    if (process.isOutsourced) throw new BusinessError("外注する工程の原価は、製品ごとの外注単価で計算します。");
    const { processId, laborRate, overheadRate } = input;
    const data = base(context, input);
    const before = await tx.processRate.findFirst({
      where: { processId, effectiveFrom: { lte: data.effectiveFrom } },
      orderBy: { effectiveFrom: "desc" },
    });
    await tx.processRate.deleteMany({ where: { processId, effectiveFrom: data.effectiveFrom } });
    const row = await tx.processRate.create({ data: { processId, laborRate, overheadRate, ...data } });
    const label = `${process.code} ${process.name}`;
    await audit(tx, context, "CREATE", {
      id: process.id,
      label,
      summary: `工程「${label}」の時間単価を、${formatDate(row.effectiveFrom)}から適用する内容で登録しました`,
      changes: diffDescriptions(
        before ? describeProcessRate(before) : {},
        describeProcessRate(row),
      ),
    });
  });
}

export async function removeProcessRate(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const row = await tx.processRate.findUnique({ where: { id }, include: { process: true } });
    if (!row) return;
    assertFuture(context, row.effectiveFrom);
    await tx.processRate.delete({ where: { id } });
    const label = `${row.process.code} ${row.process.name}`;
    await audit(tx, context, "DELETE", {
      id: row.processId,
      label,
      summary: `工程「${label}」の、${formatDate(row.effectiveFrom)}から適用する予定だった時間単価を取り消しました`,
      changes: removedDescription(describeProcessRate(row)),
    });
  });
}

export async function addEmployeeRate(context: ServiceContext, input: EmployeeRateInput) {
  assertNotPast(context, input.effectiveFrom);
  await db.$transaction(async (tx) => {
    await lockRow(tx, "employees", input.employeeId);
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: input.employeeId } });
    const data = base(context, input);
    const before = await tx.employeeRate.findFirst({
      where: { employeeId: employee.id, effectiveFrom: { lte: data.effectiveFrom } },
      orderBy: { effectiveFrom: "desc" },
    });
    await tx.employeeRate.deleteMany({ where: { employeeId: employee.id, effectiveFrom: data.effectiveFrom } });
    const row = await tx.employeeRate.create({ data: { employeeId: employee.id, hourlyRate: input.hourlyRate, ...data } });
    await audit(tx, context, "CREATE", {
      id: employee.id,
      label: `${employee.code} ${employee.name}`,
      summary: `${employee.name}さんの原価計算用の時間単価を、${formatDate(row.effectiveFrom)}から適用する内容で登録しました`,
      changes: diffDescriptions({ 時間単価: rateText(before?.hourlyRate) }, { 時間単価: rateText(row.hourlyRate) }),
    });
  });
}

export async function removeEmployeeRate(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const row = await tx.employeeRate.findUnique({ where: { id }, include: { employee: true } });
    if (!row) return;
    assertFuture(context, row.effectiveFrom);
    await tx.employeeRate.delete({ where: { id } });
    await audit(tx, context, "DELETE", {
      id: row.employeeId,
      label: `${row.employee.code} ${row.employee.name}`,
      summary: `${row.employee.name}さんの、${formatDate(row.effectiveFrom)}から適用する予定だった時間単価を取り消しました`,
      changes: removedDescription({ 時間単価: rateText(row.hourlyRate) }),
    });
  });
}
