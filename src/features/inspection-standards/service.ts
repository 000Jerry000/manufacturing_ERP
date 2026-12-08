import "server-only";
import { describeStandard, standardLabel } from "@/features/inspection-standards/columns";
import { type StandardDetail, findCurrentStandard, standardInclude } from "@/features/inspection-standards/queries";
import type { StandardInput } from "@/features/inspection-standards/schema";
import { fitsUnit } from "@/features/items/schema";
import type { Prisma } from "@/generated/prisma/client";
import { diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { auditStatusChange, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 検査基準。検査の記録がどの内容で判定したかを残すため、登録した版は変えない。
 * 内容を変えるときは新しい版を登録し、それまでの版を旧版にする。
 */

type Target = { id: string; version: number };

const ENTITY = "inspectionStandard";

const fail = (path: string, message: string): never => {
  throw new BusinessError(message, { [path]: message });
};

async function assertTarget(tx: Prisma.TransactionClient, input: StandardInput) {
  const item = await tx.item.findUnique({ where: { id: input.itemId } });
  if (!item?.isActive) return fail("itemId", "使用中の品目を選択してください。");
  if (item.type === "MATERIAL" && input.type !== "RECEIVING") {
    return fail("type", "材料の検査基準は、受入検査だけです。");
  }
  if (item.type === "PRODUCT" && input.type === "RECEIVING") {
    return fail("type", "製品の検査基準は、工程内検査か最終検査です。");
  }
  if (input.sampleSize && !fitsUnit(input.sampleSize, item.unit)) {
    return fail("sampleSize", `${item.unit}単位の整数で入力してください。`);
  }
  if (input.processId) {
    const process = await tx.process.findUnique({ where: { id: input.processId } });
    if (!process?.isActive) return fail("processId", "使用中の工程を選択してください。");
  }
}

const create = (
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  { items, ...input }: StandardInput,
  revision: number,
): Promise<StandardDetail> =>
  tx.inspectionStandard.create({
    data: {
      ...input,
      revision,
      createdById: context.actor?.id,
      createdAt: context.now,
      items: { create: items.map((item, index) => ({ ...item, lineNumber: index + 1 })) },
    },
    include: standardInclude,
  });

const DUPLICATE = "この品目と検査の種類には、使用中の検査基準があります。その基準を改訂してください。";

export async function createStandard(context: ServiceContext, input: StandardInput) {
  return db
    .$transaction(async (tx) => {
      await assertTarget(tx, input);
      const { itemId, type, processId } = input;
      if (await findCurrentStandard(tx, { itemId, type, processId })) return fail("type", DUPLICATE);
      // 使用をやめた基準をもう一度決めるときは、版の番号を続ける
      const { _max } = await tx.inspectionStandard.aggregate({
        where: { itemId, type, processId },
        _max: { revision: true },
      });
      const row = await create(tx, context, input, (_max.revision ?? 0) + 1);
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: ENTITY,
        entityId: row.id,
        entityLabel: standardLabel(row),
        summary: `検査基準「${standardLabel(row)}」を登録しました`,
        changes: diffDescriptions({}, describeStandard(row)),
      });
      return { id: row.id };
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error)) throw new BusinessError(DUPLICATE, { type: DUPLICATE });
      throw error;
    });
}

async function findCurrentForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  await lockRow(tx, "inspection_standards", id, version);
  const row = await tx.inspectionStandard.findUniqueOrThrow({ where: { id }, include: standardInclude });
  if (row.retiredAt) throw new BusinessError("旧版か、使用をやめた検査基準です。使用中の版を開いてください。");
  return row;
}

const retire = (tx: Prisma.TransactionClient, context: ServiceContext, id: string) =>
  tx.inspectionStandard.update({ where: { id }, data: { retiredAt: nowOf(context), version: { increment: 1 } } });

export async function reviseStandard(context: ServiceContext, target: Target, input: StandardInput) {
  return db.$transaction(async (tx) => {
    const before = await findCurrentForUpdate(tx, target);
    if (before.itemId !== input.itemId || before.type !== input.type || before.processId !== input.processId) {
      throw new BusinessError("検査基準の対象は変更できません。新しい検査基準を登録してください。");
    }
    await assertTarget(tx, input);
    if (!input.notes) return fail("notes", "改訂の内容を入力してください。");
    await retire(tx, context, before.id);
    const after = await create(tx, context, input, before.revision + 1);
    const previous = describeStandard(before);
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: ENTITY,
      entityId: after.id,
      entityLabel: standardLabel(after),
      summary: `検査基準「${standardLabel(after)}」に改訂しました`,
      changes: diffDescriptions(previous, withRemovedLabels(previous, describeStandard(after))),
    });
    return { id: after.id };
  });
}

/** 使用をやめると、その品目の検査では、前回の検査の項目を引き継ぐ */
export async function retireStandard(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findCurrentForUpdate(tx, target);
    await retire(tx, context, row.id);
    await auditStatusChange(tx, context, {
      entityType: ENTITY,
      entityId: row.id,
      label: standardLabel(row),
      summary: `検査基準「${standardLabel(row)}」の使用をやめました`,
      before: "使用中",
      after: "使用停止",
    });
  });
}
