import "server-only";
import { assertSelectableDefects } from "@/features/categories/service";
import { DEFECT_REPORT_AUDIT_COLUMNS } from "@/features/defect-reports/columns";
import { type DefectReportDetail, defectReportInclude } from "@/features/defect-reports/queries";
import {
  ACTION_TYPE_LABELS,
  type AddActionInput,
  DEFECT_REPORT_STATUS,
  type DefectReportInput,
  type InvestigationInput,
} from "@/features/defect-reports/schema";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import type { Prisma } from "@/generated/prisma/client";
import type { CorrectiveActionStatus, DefectReportStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDate, fromIsoDate } from "@/lib/format";
import { assertStatus, notifyApprovers } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

/**
 * 不適合の報告と対策。
 *
 * 報告する(調査中)→ 原因と不適合品の扱いを決め、対策を登録する(対策中)
 * → 担当者が実施し、別の人が効果を確かめる → すべて確かめたら完了にする
 *
 * 在庫は動かさない。不合格品の廃棄や返品は、検査の承認、在庫の調整、仕入先への返品で登録する。
 */

type Tx = Prisma.TransactionClient;
type Target = { id: string; version: number };
type ActionTarget = { id: string };

const ENTITY = "defectReport";
const ACTIVE: readonly DefectReportStatus[] = ["OPEN", "IN_PROGRESS"];
const FINISHED = "完了か取り消した不適合は変更できません。";

const labelOf = (row: Pick<DefectReportDetail, "number" | "item">) => `${row.number} ${row.item.name}`;
const describeReport = (row: DefectReportDetail) => describe(DEFECT_REPORT_AUDIT_COLUMNS, row);

const fail = (path: string, message: string): never => {
  throw new BusinessError(message, { [path]: message });
};

const notice = (row: Pick<DefectReportDetail, "id" | "number" | "item">, title: string, body: string) => ({
  title,
  body: `${labelOf(row)}: ${body}`.slice(0, 500),
  href: `/defect-reports/${row.id}`,
});

function assertNotFuture(context: ServiceContext, path: string, isoDate: string) {
  if (isoDate > businessToday(nowOf(context))) fail(path, "今日までの日付を入力してください。");
}

/** 元の記録があれば、品目・製造番号・仕入先をその記録に合わせる */
async function resolveSource(tx: Tx, input: DefectReportInput) {
  if (input.inspectionId) {
    const inspection = await tx.inspection.findUnique({
      where: { id: input.inspectionId },
      include: { goodsReceiptLine: { include: { goodsReceipt: true } } },
    });
    if (!inspection || inspection.status === "CANCELLED") {
      throw new BusinessError("元の検査が取り消されています。画面を再読み込みしてください。");
    }
    return {
      source: "INSPECTION" as const,
      inspectionId: inspection.id,
      workLogId: null,
      itemId: inspection.itemId,
      productionOrderId: inspection.productionOrderId,
      supplierId: inspection.goodsReceiptLine?.goodsReceipt.supplierId ?? null,
    };
  }
  if (input.workLogId) {
    const log = await tx.workLog.findUnique({
      where: { id: input.workLogId },
      include: { operation: { include: { productionOrder: true } } },
    });
    if (!log || log.cancelledAt) {
      throw new BusinessError("元の作業実績が取り消されています。画面を再読み込みしてください。");
    }
    return {
      source: "PRODUCTION" as const,
      inspectionId: null,
      workLogId: log.id,
      itemId: log.operation.productionOrder.itemId,
      productionOrderId: log.operation.productionOrderId,
      supplierId: null,
    };
  }
  const order = input.productionNumber
    ? await tx.productionOrder.findUnique({ where: { number: input.productionNumber } })
    : null;
  if (input.productionNumber && !order) return fail("productionNumber", "この製造番号は見つかりません。");
  if (order && order.itemId !== input.itemId) return fail("productionNumber", "選択した品目の製造番号ではありません。");
  return {
    source: input.source,
    inspectionId: null,
    workLogId: null,
    itemId: input.itemId,
    productionOrderId: order?.id ?? null,
    supplierId: input.supplierId,
  };
}

async function buildData(tx: Tx, context: ServiceContext, input: DefectReportInput, before?: DefectReportDetail) {
  assertNotFuture(context, "occurredOn", input.occurredOn);
  const source = await resolveSource(tx, input);
  const item = await tx.item.findUnique({ where: { id: source.itemId } });
  if (!item) return fail("itemId", "品目が見つかりません。");
  if (!fitsUnit(input.quantity, item.unit)) return fail("quantity", `${item.unit}単位の整数で入力してください。`);
  await assertSelectableDefects(tx, [input.defectCategoryId], [before?.defectCategoryId ?? null], () => "defectCategoryId");
  return {
    ...source,
    customerId: source.source === "CUSTOMER" ? input.customerId : null,
    occurredOn: fromIsoDate(input.occurredOn),
    defectCategoryId: input.defectCategoryId,
    quantity: input.quantity,
    description: input.description,
    reporterId: input.reporterId,
  };
}

export async function createDefectReport(context: ServiceContext, input: DefectReportInput) {
  return db.$transaction(async (tx) => {
    const data = await buildData(tx, context, input);
    const row = await tx.defectReport.create({
      data: {
        ...data,
        number: await nextDocumentNumber(tx, "NC", input.occurredOn),
        createdById: context.actor?.id,
        createdAt: context.now,
      },
      include: defectReportInclude,
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: ENTITY,
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `不適合「${labelOf(row)}」を報告しました`,
      changes: diffDescriptions({}, describeReport(row)),
    });
    await notifyApprovers(tx, context, "inspections.approve", {
      category: "QUALITY",
      ...notice(row, "不適合が報告されました", row.description),
    });
    return { id: row.id, number: row.number };
  });
}

async function findForUpdate(tx: Tx, { id, version }: { id: string; version?: number }) {
  await lockRow(tx, "defect_reports", id, version);
  return tx.defectReport.findUniqueOrThrow({ where: { id }, include: defectReportInclude });
}

async function audit(tx: Tx, context: ServiceContext, row: DefectReportDetail, summary: string, details: Record<string, string>) {
  await writeAudit(tx, context, {
    action: "UPDATE",
    entityType: ENTITY,
    entityId: row.id,
    entityLabel: labelOf(row),
    summary: `不適合「${labelOf(row)}」${summary}`,
    changes: diffDescriptions({}, details),
  });
}

async function applyUpdate(
  tx: Tx,
  context: ServiceContext,
  before: DefectReportDetail,
  data: Prisma.DefectReportUncheckedUpdateInput,
  verb: string,
) {
  const after = await tx.defectReport.update({
    where: { id: before.id },
    data: { ...data, version: { increment: 1 } },
    include: defectReportInclude,
  });
  const changes = diffDescriptions(describeReport(before), describeReport(after));
  if (Object.keys(changes).length === 0) return;
  await writeAudit(tx, context, {
    action: "UPDATE",
    entityType: ENTITY,
    entityId: after.id,
    entityLabel: labelOf(after),
    summary: `不適合「${labelOf(after)}」${verb}`,
    changes,
  });
}

export async function updateDefectReport(context: ServiceContext, target: Target, input: DefectReportInput) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, target);
    assertStatus(before.status, ACTIVE, FINISHED);
    if (before.inspectionId !== input.inspectionId || before.workLogId !== input.workLogId) {
      throw new BusinessError("元の検査や作業実績は変更できません。取り消して、報告し直してください。");
    }
    await applyUpdate(tx, context, before, await buildData(tx, context, input, before), "を変更しました");
  });
}

export async function investigateDefect(context: ServiceContext, { id, version, ...input }: InvestigationInput) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, { id, version });
    assertStatus(before.status, ACTIVE, FINISHED);
    if (input.disposition === "RETURN" && !before.supplierId) {
      return fail("disposition", "仕入先がある不適合だけ、返品を選べます。");
    }
    await applyUpdate(tx, context, before, input, "の原因と扱いを記録しました");
  });
}

type Transition = {
  from: readonly DefectReportStatus[];
  to: DefectReportStatus;
  invalid: string;
  verb: string;
  data?: Prisma.DefectReportUncheckedUpdateInput;
  details?: Record<string, string>;
};

async function transition(tx: Tx, context: ServiceContext, row: DefectReportDetail, options: Transition) {
  assertStatus(row.status, options.from, options.invalid);
  await tx.defectReport.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: ENTITY,
    entityId: row.id,
    label: labelOf(row),
    summary: `不適合「${labelOf(row)}」${options.verb}`,
    before: DEFECT_REPORT_STATUS[row.status].label,
    after: DEFECT_REPORT_STATUS[options.to].label,
    details: options.details,
  });
}

export async function closeDefectReport(context: ServiceContext, target: Target, closeNotes: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ACTIVE, FINISHED);
    if (!row.cause || !row.disposition) throw new BusinessError("原因と、不適合品の扱いを記録してください。");
    if (row.actions.length === 0) throw new BusinessError("対策を1件以上登録してください。");
    if (row.actions.some((action) => action.status !== "VERIFIED")) {
      throw new BusinessError("効果を確認していない対策があります。すべて確認してから完了にしてください。");
    }
    await transition(tx, context, row, {
      from: ACTIVE,
      to: "CLOSED",
      invalid: FINISHED,
      verb: "を完了にしました",
      data: { closedAt: nowOf(context), closedById: context.actor?.id ?? null, closeNotes },
      details: { 完了の所見: closeNotes },
    });
  });
}

/** 再発したときなどに、対策を続けられるようにする */
export async function reopenDefectReport(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["CLOSED"],
      to: "IN_PROGRESS",
      invalid: "完了にした不適合だけ再開できます。",
      verb: "を再開しました",
      data: { closedAt: null, closedById: null, closeNotes: "" },
      details: { 再開の理由: reason },
    });
  });
}

export async function cancelDefectReport(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ACTIVE,
      to: "CANCELLED",
      invalid: "完了か取り消した不適合は、取り消せません。",
      verb: "を取り消しました",
      data: { cancelReason: reason },
      details: { 取消の理由: reason },
    });
  });
}

// ---- 対策 --------------------------------------------------

export async function addCorrectiveAction(context: ServiceContext, { id, version, ...input }: AddActionInput) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, { id, version });
    assertStatus(row.status, ACTIVE, FINISHED);
    const assignee = await tx.employee.findUnique({ where: { id: input.assigneeId }, include: { user: true } });
    if (!assignee || assignee.retirementDate) return fail("assigneeId", "在籍中の社員を選択してください。");
    if (input.dueDate < businessToday(nowOf(context))) return fail("dueDate", "今日以降の日付を入力してください。");
    await tx.correctiveAction.create({
      data: { ...input, dueDate: fromIsoDate(input.dueDate), defectReportId: id, createdAt: context.now },
    });
    await tx.defectReport.update({ where: { id }, data: { status: "IN_PROGRESS", version: { increment: 1 } } });
    await audit(tx, context, row, "に対策を登録しました", {
      対策の種類: ACTION_TYPE_LABELS[input.type],
      対策の内容: input.description,
      担当する人: assignee.name,
      期限: input.dueDate.replaceAll("-", "/"),
    });
    if (assignee.user?.isActive && assignee.user.id !== context.actor?.id) {
      await notify(tx, context, [assignee.user.id], {
        category: "ASSIGNMENT",
        ...notice(row, "不適合の対策を担当することになりました", input.description),
      });
    }
  });
}

/** 対策の行は、報告の行をロックしてから読む */
async function findActionForUpdate(
  tx: Tx,
  { id }: ActionTarget,
  from: readonly CorrectiveActionStatus[],
  invalid: string,
) {
  const found = await tx.correctiveAction.findUnique({ where: { id } });
  if (!found) throw new BusinessError("対象の対策が見つかりません。画面を再読み込みしてください。");
  const report = await findForUpdate(tx, { id: found.defectReportId });
  assertStatus(report.status, ACTIVE, FINISHED);
  const action = report.actions.find((row) => row.id === id);
  if (!action) throw new BusinessError("対象の対策が見つかりません。画面を再読み込みしてください。");
  assertStatus(action.status, from, invalid);
  return { report, action };
}

async function updateAction(tx: Tx, id: string, reportId: string, data: Prisma.CorrectiveActionUncheckedUpdateInput) {
  await tx.correctiveAction.update({ where: { id }, data });
  await tx.defectReport.update({ where: { id: reportId }, data: { version: { increment: 1 } } });
}

export async function completeCorrectiveAction(
  context: ServiceContext,
  input: ActionTarget & { completedOn: string; result: string },
) {
  assertNotFuture(context, "completedOn", input.completedOn);
  await db.$transaction(async (tx) => {
    const { report, action } = await findActionForUpdate(tx, input, ["OPEN"], "未実施の対策だけ、実施を記録できます。");
    await updateAction(tx, action.id, report.id, {
      status: "DONE",
      completedOn: fromIsoDate(input.completedOn),
      result: input.result,
      completedById: context.actor?.id ?? null,
    });
    await audit(tx, context, report, "の対策を実施しました", {
      対策の内容: action.description,
      実施日: formatDate(fromIsoDate(input.completedOn)),
      実施した内容: input.result,
    });
    await notifyApprovers(
      tx,
      context,
      "inspections.approve",
      notice(report, "対策の効果を確認してください", action.description),
    );
  });
}

/** 実施を記録した本人は、効果を確認できない(システム管理者を除く) */
export async function verifyCorrectiveAction(context: ServiceContext, input: ActionTarget & { verification: string }) {
  await db.$transaction(async (tx) => {
    const { report, action } = await findActionForUpdate(
      tx,
      input,
      ["DONE"],
      "実施を記録した対策だけ、効果を確認できます。",
    );
    if (action.completedById && action.completedById === context.actor?.id && !context.actor.isAdmin) {
      throw new BusinessError("自分が実施を記録した対策は確認できません。ほかの承認者に依頼してください。");
    }
    await updateAction(tx, action.id, report.id, {
      status: "VERIFIED",
      verification: input.verification,
      verifiedAt: nowOf(context),
      verifiedById: context.actor?.id ?? null,
    });
    await audit(tx, context, report, "の対策の効果を確認しました", {
      対策の内容: action.description,
      確認した結果: input.verification,
    });
  });
}

/** 効果が足りない対策を、未実施に戻す */
export async function returnCorrectiveAction(context: ServiceContext, { reason, ...target }: ActionTarget & { reason: string }) {
  await db.$transaction(async (tx) => {
    const { report, action } = await findActionForUpdate(tx, target, ["DONE"], "確認待ちの対策だけ、やり直しにできます。");
    await updateAction(tx, action.id, report.id, {
      status: "OPEN",
      completedOn: null,
      result: "",
      completedById: null,
    });
    await audit(tx, context, report, "の対策をやり直しにしました", {
      対策の内容: action.description,
      やり直す理由: reason,
    });
    if (action.completedById && action.completedById !== context.actor?.id) {
      await notify(tx, context, [action.completedById], {
        category: "ASSIGNMENT",
        ...notice(report, "対策のやり直しを依頼されました", reason),
      });
    }
  });
}

export async function removeCorrectiveAction(context: ServiceContext, target: ActionTarget) {
  await db.$transaction(async (tx) => {
    const { report, action } = await findActionForUpdate(tx, target, ["OPEN"], "未実施の対策だけ削除できます。");
    await tx.correctiveAction.delete({ where: { id: action.id } });
    await tx.defectReport.update({
      where: { id: report.id },
      // 対策がなくなったら、調査中に戻す
      data: { status: report.actions.length === 1 ? "OPEN" : report.status, version: { increment: 1 } },
    });
    await audit(tx, context, report, "の対策を削除しました", { 対策の内容: action.description });
  });
}
