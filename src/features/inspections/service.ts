import "server-only";
import { assertSelectableDefects } from "@/features/categories/service";
import { type StandardDetail, findCurrentStandard, standardInclude } from "@/features/inspection-standards/queries";
import { INSPECTION_COLUMNS, describeMeasurements, inspectionTarget } from "@/features/inspections/columns";
import { type InspectionDetail, inspectionInclude } from "@/features/inspections/queries";
import {
  INSPECTION_STATUS,
  INSPECTION_TYPE_LABELS,
  type InspectionInput,
  judgeInspection,
  judgeMeasurement,
} from "@/features/inspections/schema";
import { fitsUnit } from "@/features/items/schema";
import type { MaterialConsumption } from "@/features/production/material-schema";
import { completeProduction, revertCompletion } from "@/features/production/completion";
import { applyProgress, loadProductionForUpdate } from "@/features/production/progress";
import { returnableInclude, returnedQuantityOf } from "@/features/purchase-returns/queries";
import { cancelInspectionReturn, returnRejectedGoods } from "@/features/purchase-returns/service";
import type { Prisma } from "@/generated/prisma/client";
import type { InspectionResult, InspectionStatus, InspectionType } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, formatDecimal, fromIsoDate } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import {
  assertNotSelfApproval,
  assertStatus,
  notifyApprovers,
  notifyRequester,
} from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { auditStatusChange, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { postMovements, reverseMovements } from "@/server/stock";

/**
 * 品質検査。承認すると、結果を在庫と指示書に反映する。
 *
 * - 受入検査: 不合格の分を在庫から除く
 * - 工程内検査: 工程の良品のうち、不合格の分を不良に変える
 * - 最終検査: 残りの部材を消費し、合格の分を完成品として入庫して、指示書を完成にする
 *
 * 入荷 → 指示書 → 検査 → 在庫の順にロックする。
 */

type Target = { id: string; version: number };

const labelOf = (row: InspectionDetail) => `${row.number} ${row.item.name}`;
const describeInspection = (row: InspectionDetail) => ({
  ...describe(INSPECTION_COLUMNS, row),
  ...describeMeasurements(row),
});

type Subject = {
  itemId: string;
  unit: string;
  /** 工程内検査の工程。検査基準を決める単位になる */
  processId: string | null;
  /** 検査できる上限。最終検査では、この全数を検査する */
  available: Decimal;
  /** 受入検査で、発注の残りを打ち切っているか。代替品を受け取れない */
  isOrderClosed?: boolean;
  data: Pick<
    Prisma.InspectionUncheckedCreateInput,
    "goodsReceiptLineId" | "productionOrderId" | "operationId"
  >;
};

/** 検査の対象を確認し、指示書の場合はロックする */
async function resolveSubject(
  tx: Prisma.TransactionClient,
  type: InspectionType,
  targetId: string,
): Promise<Subject> {
  if (type === "RECEIVING") {
    const found = await tx.goodsReceiptLine.findUnique({ where: { id: targetId } });
    // 入荷の取消や返品と同時に進まないようにする
    if (found) await lockRow(tx, "goods_receipts", found.goodsReceiptId);
    const line = await tx.goodsReceiptLine.findUnique({
      where: { id: targetId },
      include: {
        goodsReceipt: {
          include: {
            purchaseOrder: {
              select: { closeReason: true, productionOrder: { select: { number: true, linksInventory: true } } },
            },
          },
        },
        returnLines: returnableInclude.returnLines,
        purchaseOrderLine: { include: { item: true } },
      },
    });
    const item = line?.purchaseOrderLine.item;
    if (!line || !item) throw new BusinessError("在庫にする品目の入荷だけ、受入検査を登録できます。");
    const { productionOrder } = line.goodsReceipt.purchaseOrder;
    if (productionOrder && !productionOrder.linksInventory) {
      throw new BusinessError(
        `指示書「${productionOrder.number}」のための入荷は、在庫に入れないため、受入検査を登録できません。不良は、入荷の返品数に入力してください。`,
      );
    }
    if (line.goodsReceipt.cancelledAt) throw new BusinessError("取り消した入荷には、受入検査を登録できません。");
    return {
      itemId: item.id,
      unit: item.unit,
      processId: null,
      available: toDecimal(line.acceptedQuantity).sub(returnedQuantityOf(line)),
      isOrderClosed: !!line.goodsReceipt.purchaseOrder.closeReason,
      data: { goodsReceiptLineId: line.id },
    };
  }
  const orderId =
    type === "FINAL"
      ? targetId
      : (await tx.productionOrderOperation.findUnique({ where: { id: targetId } }))?.productionOrderId;
  if (!orderId) throw new BusinessError("対象の工程が見つかりません。画面を再読み込みしてください。");
  const order = await loadProductionForUpdate(tx, orderId);
  const base = { itemId: order.itemId, unit: order.item.unit, processId: null };
  if (type === "FINAL") {
    assertStatus(order.status, ["INSPECTION"], "すべての工程が完了した指示書だけ、最終検査を登録できます。");
    return { ...base, available: toDecimal(order.operations.at(-1)!.goodQuantity), data: { productionOrderId: order.id } };
  }
  assertStatus(
    order.status,
    ["IN_PROGRESS", "INSPECTION"],
    "製造中の指示書だけ、工程内検査を登録できます。",
  );
  const operation = order.operations.find((row) => row.id === targetId)!;
  return {
    ...base,
    processId: operation.processId,
    available: toDecimal(operation.goodQuantity),
    data: { productionOrderId: order.id, operationId: operation.id },
  };
}

function assertQuantities(
  subject: Subject,
  input: { type: InspectionType; quantity: string; defects: { quantity: string }[] },
) {
  const fail = (path: string, message: string): never => {
    throw new BusinessError(`${message}。`, { [path]: message });
  };
  const quantity = toDecimal(input.quantity);
  if (!fitsUnit(input.quantity, subject.unit)) fail("quantity", `検査数は、${subject.unit}単位の整数で入力してください`);
  const available = `${formatDecimal(subject.available)}${subject.unit}`;
  if (input.type === "FINAL" && !quantity.eq(subject.available)) {
    fail("quantity", `最終検査は、最後の工程の良品(${available})の全数を対象にしてください`);
  }
  if (input.type !== "FINAL" && quantity.isZero()) fail("quantity", "検査数は、0より大きい数値を入力してください");
  if (quantity.gt(subject.available)) fail("quantity", `検査数が、対象の数(${available})を超えています`);
  input.defects.forEach((line, index) => {
    if (!fitsUnit(line.quantity, subject.unit)) {
      fail(`defects.${index}.quantity`, `${subject.unit}単位の整数で入力してください`);
    }
  });
  const defectQuantity = sum(input.defects.map((line) => line.quantity));
  if (defectQuantity.gt(quantity)) fail("quantity", "不合格数の合計が、検査数を超えています");
  return defectQuantity;
}

/** 新しい検査では使用中の検査基準を、登録済みの検査の変更では、登録したときの版を使う */
async function resolveStandard(
  tx: Prisma.TransactionClient,
  subject: Subject,
  input: InspectionInput,
  before?: InspectionDetail,
) {
  const standard = before
    ? before.standardId &&
      (await tx.inspectionStandard.findUnique({ where: { id: before.standardId }, include: standardInclude }))
    : await findCurrentStandard(tx, { itemId: subject.itemId, type: input.type, processId: subject.processId });
  if ((standard ? standard.id : null) !== input.standardId) {
    throw new BusinessError("検査基準が変わりました。画面を再読み込みして、入力し直してください。");
  }
  if (standard) assertSampling(subject, standard, input);
  return standard || null;
}

/** 検査基準で決めた数を、検査しているか。対象がそれより少なければ、全数を検査する */
function assertSampling(subject: Subject, standard: StandardDetail, input: InspectionInput) {
  if (input.type === "FINAL") return;
  const required = standard.sampleSize
    ? Decimal.min(toDecimal(standard.sampleSize), subject.available)
    : subject.available;
  if (toDecimal(input.quantity).gte(required)) return;
  const message = `検査基準では、${formatDecimal(required)}${subject.unit}の検査が必要です`;
  throw new BusinessError(`${message}。`, { quantity: message });
}

/**
 * 受入検査で、在庫から除く数と、その扱いを決める。
 * 抜き取りで不合格になったロットは全数を除ける。選別した場合は、不合格数だけを除く。
 */
function resolveRejection(
  subject: Subject,
  input: InspectionInput,
  result: InspectionResult,
  defectQuantity: Decimal,
) {
  const none = { rejectsLot: false, rejectedQuantity: "0", disposition: null };
  if (input.type !== "RECEIVING") return none;
  const rejectsLot = input.rejectScope === "LOT";
  if (rejectsLot && result !== "FAILED") {
    const message = "ロット全体を不合格にできるのは、検査が不合格のときだけです";
    throw new BusinessError(`${message}。`, { rejectScope: message });
  }
  const rejected = rejectsLot ? subject.available : defectQuantity;
  if (rejected.isZero()) return none;
  if (!input.disposition) {
    const message = "不合格品の扱いを選択してください";
    throw new BusinessError(`${message}。`, { disposition: message });
  }
  if (input.disposition === "RETURN_REPLACE" && subject.isOrderClosed) {
    const message = "残りの入荷を打ち切った発注では、代替品を受け取れません";
    throw new BusinessError(`${message}。`, { disposition: message });
  }
  return { rejectsLot, rejectedQuantity: rejected.toString(), disposition: input.disposition };
}

/** 入荷の 1 明細に、受入検査は 1 つまで。取り消した検査は数えない */
async function assertFirstReceivingInspection(
  tx: Prisma.TransactionClient,
  input: InspectionInput,
  before?: InspectionDetail,
) {
  if (input.type !== "RECEIVING") return;
  const other = await tx.inspection.findFirst({
    where: { goodsReceiptLineId: input.targetId, status: { not: "CANCELLED" }, id: { not: before?.id } },
  });
  if (other) throw duplicateReceiving(other.number);
}

/** 検査基準の項目は、すべて測定する。名前や規格は、画面から届いた値ではなく基準の値を使う */
function resolveMeasurements(input: InspectionInput, standard: StandardDetail | null) {
  const items = standard?.items ?? [];
  const missing = items.find(
    (item) => input.measurements.filter((line) => line.standardItemId === item.id).length !== 1,
  );
  if (missing) throw new BusinessError(`検査基準の項目「${missing.name}」の結果を入力してください。`);
  return input.measurements.map(({ judgement, ...line }, index) => {
    const item = items.find((row) => row.id === line.standardItemId);
    if (line.standardItemId && !item) {
      throw new BusinessError("検査基準にない項目があります。画面を再読み込みしてください。");
    }
    const { name, method, criteria, unit } = item ?? { ...line, method: "", criteria: "" };
    const limits = item
      ? { lowerLimit: item.lowerLimit?.toString() ?? null, upperLimit: item.upperLimit?.toString() ?? null }
      : { lowerLimit: line.lowerLimit, upperLimit: line.upperLimit };
    if ((limits.lowerLimit !== null || limits.upperLimit !== null) && line.measuredValue === null) {
      throw new BusinessError(`「${name}」の測定値を入力してください。`, {
        [`measurements.${index}.measuredValue`]: "測定値を入力してください",
      });
    }
    const { standardItemId, measuredValue, notes } = line;
    return {
      ...limits,
      standardItemId,
      name,
      method,
      criteria,
      unit,
      measuredValue,
      notes,
      lineNumber: index + 1,
      isPassed: judgeMeasurement({ ...limits, measuredValue, judgement }),
    };
  });
}

async function buildData(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: InspectionInput,
  before?: InspectionDetail,
) {
  const subject = await resolveSubject(tx, input.type, input.targetId);
  await assertFirstReceivingInspection(tx, input, before);
  const defectQuantity = assertQuantities(subject, input);
  const standard = await resolveStandard(tx, subject, input, before);
  const measurements = resolveMeasurements(input, standard);
  const allowedDefectRate = standard?.allowedDefectRate.toString() ?? "0";
  const result = judgeInspection({ quantity: input.quantity, defectQuantity, allowedDefectRate, measurements });
  if (result === "SPECIAL" && !input.notes) {
    const message = "規格を外れた項目があります。特別採用とする理由を備考に入力してください";
    throw new BusinessError(`${message}。`, { notes: message });
  }
  const rejection = resolveRejection(subject, input, result, defectQuantity);
  await assertSelectableDefects(
    tx,
    input.defects.map((line) => line.defectCategoryId),
    before?.defects.map((line) => line.defectCategoryId) ?? [],
    (id) => `defects.${input.defects.findIndex((line) => line.defectCategoryId === id)}.defectCategoryId`,
  );
  if (input.inspectionDate > businessToday(nowOf(context))) {
    const message = "今日までの日付を入力してください。";
    throw new BusinessError(message, { inspectionDate: message });
  }
  if (input.warehouseId) {
    const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!warehouse?.isActive) {
      const message = "使用中の倉庫を選択してください。";
      throw new BusinessError(message, { warehouseId: message });
    }
  }
  return {
    header: {
      ...subject.data,
      type: input.type,
      itemId: subject.itemId,
      warehouseId: input.type === "IN_PROCESS" ? null : input.warehouseId,
      inspectionDate: fromIsoDate(input.inspectionDate),
      inspectorId: input.inspectorId,
      standardId: standard?.id ?? null,
      quantity: input.quantity,
      defectQuantity: defectQuantity.toString(),
      allowedDefectRate,
      result,
      ...rejection,
      notes: input.notes,
    },
    measurements,
    defects: input.defects.map((line, index) => ({ ...line, lineNumber: index + 1 })),
  };
}

const duplicateFinal = () =>
  new BusinessError("この指示書の最終検査は、既に登録されています。画面を再読み込みしてください。");

const duplicateReceiving = (number?: string) =>
  new BusinessError(
    `この入荷の明細には、既に受入検査${number ? `「${number}」` : ""}があります。検査をやり直す場合は、その検査を編集するか、取り消してください。`,
  );

export async function createInspection(context: ServiceContext, input: InspectionInput) {
  return db
    .$transaction(async (tx) => {
      const { header, measurements, defects } = await buildData(tx, context, input);
      const row = await tx.inspection.create({
        data: {
          ...header,
          number: await nextDocumentNumber(tx, "QC", input.inspectionDate),
          createdById: context.actor?.id,
          createdAt: context.now,
          measurements: { create: measurements },
          defects: { create: defects },
        },
        include: inspectionInclude,
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "inspection",
        entityId: row.id,
        entityLabel: labelOf(row),
        summary: `${INSPECTION_TYPE_LABELS[row.type]}「${labelOf(row)}」を登録しました`,
        changes: diffDescriptions({}, describeInspection(row)),
      });
      return { id: row.id, number: row.number };
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error)) throw input.type === "FINAL" ? duplicateFinal() : duplicateReceiving();
      throw error;
    });
}

/** 指示書がある場合は先にロックし、検査の行をロックして読み込む */
async function findForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  const found = await tx.inspection.findUnique({ where: { id } });
  if (!found) throw new BusinessError("対象の検査が見つかりません。削除された可能性があります。");
  if (found.goodsReceiptLineId) {
    // 返品と同じく、発注 → 入荷の順にロックする
    const line = await tx.goodsReceiptLine.findUniqueOrThrow({
      where: { id: found.goodsReceiptLineId },
      include: { goodsReceipt: { select: { purchaseOrderId: true } } },
    });
    await lockRow(tx, "purchase_orders", line.goodsReceipt.purchaseOrderId);
    await lockRow(tx, "goods_receipts", line.goodsReceiptId);
  }
  if (found.productionOrderId) await lockRow(tx, "production_orders", found.productionOrderId);
  await lockRow(tx, "inspections", id, version);
  return tx.inspection.findUniqueOrThrow({ where: { id }, include: inspectionInclude });
}

const targetIdOf = (row: InspectionDetail) => (row.goodsReceiptLineId ?? row.operationId ?? row.productionOrderId)!;

export async function updateInspection(context: ServiceContext, target: Target, input: InspectionInput) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, target);
    assertStatus(before.status, ["DRAFT"], "作成中の検査だけ編集できます。");
    if (before.type !== input.type || targetIdOf(before) !== input.targetId) {
      throw new BusinessError("検査の種類と対象は変更できません。削除して、登録し直してください。");
    }
    const { header, measurements, defects } = await buildData(tx, context, input, before);
    await tx.inspectionMeasurement.deleteMany({ where: { inspectionId: before.id } });
    await tx.inspectionDefect.deleteMany({ where: { inspectionId: before.id } });
    const after = await tx.inspection.update({
      where: { id: before.id },
      data: {
        ...header,
        version: { increment: 1 },
        measurements: { create: measurements },
        defects: { create: defects },
      },
      include: inspectionInclude,
    });
    const previous = describeInspection(before);
    const changes = diffDescriptions(previous, withRemovedLabels(previous, describeInspection(after)));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "inspection",
      entityId: after.id,
      entityLabel: labelOf(after),
      summary: `${INSPECTION_TYPE_LABELS[after.type]}「${labelOf(after)}」を変更しました`,
      changes,
    });
  });
}

export async function removeInspection(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["DRAFT"], "作成中の検査だけ削除できます。");
    const report = await tx.defectReport.findFirst({ where: { inspectionId: row.id }, select: { number: true } });
    if (report) {
      throw new BusinessError(`この検査から不適合「${report.number}」を報告しているため、削除できません。`);
    }
    await tx.inspectionMeasurement.deleteMany({ where: { inspectionId: row.id } });
    await tx.inspectionDefect.deleteMany({ where: { inspectionId: row.id } });
    await tx.inspection.delete({ where: { id: row.id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "inspection",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `${INSPECTION_TYPE_LABELS[row.type]}「${labelOf(row)}」を削除しました`,
      changes: removedDescription(describeInspection(row)),
    });
  });
}

type Transition = {
  from: readonly InspectionStatus[];
  to: InspectionStatus;
  invalid: string;
  verb: string;
  data?: Prisma.InspectionUncheckedUpdateInput;
  details?: Record<string, string>;
};

async function transition(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  row: InspectionDetail,
  options: Transition,
) {
  assertStatus(row.status, options.from, options.invalid);
  await tx.inspection.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "inspection",
    entityId: row.id,
    label: labelOf(row),
    summary: `${INSPECTION_TYPE_LABELS[row.type]}「${labelOf(row)}」${options.verb}`,
    before: INSPECTION_STATUS[row.status].label,
    after: INSPECTION_STATUS[options.to].label,
    details: options.details,
  });
}

const notice = (row: InspectionDetail, title: string, body = `${labelOf(row)}(${inspectionTarget(row)})`) => ({
  title,
  body: body.slice(0, 500),
  href: `/inspections/${row.id}`,
});

export async function requestInspectionApproval(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["DRAFT"],
      to: "PENDING",
      invalid: "作成中の検査だけ申請できます。",
      verb: "の承認を申請しました",
      data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    });
    await notifyApprovers(
      tx,
      context,
      "inspections.approve",
      notice(row, `${INSPECTION_TYPE_LABELS[row.type]}の承認依頼が届いています`),
    );
  });
}

export async function withdrawInspection(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "DRAFT",
      invalid: "承認待ちの検査だけ取り下げられます。",
      verb: "の申請を取り下げました",
      data: { requestedById: null },
    });
  });
}

export async function rejectInspection(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "DRAFT",
      invalid: "承認待ちの検査だけ差し戻せます。",
      verb: "を差し戻しました",
      data: { rejectionReason: reason },
      details: { 差し戻しの理由: reason },
    });
    await notifyRequester(
      tx,
      context,
      row.requestedById,
      notice(row, "検査が差し戻されました", `${labelOf(row)}: ${reason}`),
    );
  });
}

/** 最終検査の承認では、完成までに使った部材のうち、まだ出庫していない分を consumptions で渡す */
export async function approveInspection(
  context: ServiceContext,
  target: Target,
  consumptions: MaterialConsumption[] = [],
) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの検査だけ承認できます。");
    assertNotSelfApproval(context, row.requestedById);
    // 登録してから承認するまでの間に、対象の数量が変わっていないかを確かめる
    const subject = await resolveSubject(tx, row.type, targetIdOf(row));
    assertQuantities(subject, {
      type: row.type,
      quantity: row.quantity.toString(),
      defects: row.defects.map((line) => ({ quantity: line.quantity.toString() })),
    });
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "APPROVED",
      invalid: "承認待ちの検査だけ承認できます。",
      verb: "を承認しました",
      data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
    });
    if (row.type === "FINAL") {
      await completeProduction(tx, context, {
        productionOrderId: row.productionOrderId!,
        passed: row.quantity.sub(row.defectQuantity),
        warehouseId: row.warehouseId!,
        inspectionId: row.id,
        consumptions,
      });
    }
    else if (row.type === "RECEIVING") await applyRejection(tx, context, row, subject);
    else if (row.defectQuantity.gt(0)) await applyDefects(tx, context, row);
    await notifyRequester(tx, context, row.requestedById, notice(row, "検査が承認されました"));
  });
}

/** 工程内検査の不合格を、工程の良品数と不良数に反映する */
async function applyDefects(tx: Prisma.TransactionClient, context: ServiceContext, row: InspectionDetail) {
  await applyProgress(tx, context, row.productionOrderId!, {
    operationId: row.operationId!,
    good: row.defectQuantity.neg(),
    defect: row.defectQuantity,
  });
}

/**
 * 受入検査で不合格にした品物を在庫から除く。ロット全体を不合格にした場合は、承認したときに残っている全数を除く。
 * 仕入先へ返品する場合は返品を記録し(代替品なら発注残に戻す)、廃棄する場合は在庫の調整として記録する。
 */
async function applyRejection(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  row: InspectionDetail,
  subject: Subject,
) {
  const rejected = row.rejectsLot ? subject.available : row.defectQuantity;
  if (!rejected.eq(row.rejectedQuantity)) {
    await tx.inspection.update({ where: { id: row.id }, data: { rejectedQuantity: rejected.toString() } });
  }
  if (rejected.isZero() || !row.disposition) return;
  if (row.disposition === "SCRAP") {
    await postMovements(tx, context, [
      {
        type: "ADJUSTMENT",
        itemId: row.itemId,
        warehouseId: row.warehouseId!,
        movedOn: businessToday(nowOf(context)),
        quantity: rejected.neg(),
        reason: `${row.number} 受入検査で不合格(廃棄)`,
        inspectionId: row.id,
      },
    ]);
    return;
  }
  await returnRejectedGoods(
    tx,
    context,
    {
      id: row.id,
      number: row.number,
      goodsReceiptLineId: row.goodsReceiptLineId!,
      warehouseId: row.warehouseId!,
      disposition: row.disposition,
    },
    rejected,
  );
}

/** 完成のときに消費した部材を、出庫していない状態に戻す。在庫は、入出庫の取消で戻る */
async function restoreConsumption(tx: Prisma.TransactionClient, productionOrderId: string, inspectionId: string) {
  const rows = await tx.stockMovement.findMany({
    where: { inspectionId, type: "ISSUE", reversesId: null, reversedBy: null },
  });
  for (const row of rows) {
    await tx.productionOrderMaterial.updateMany({
      where: { productionOrderId, itemId: row.itemId },
      data: { issuedQuantity: { increment: row.quantity } },
    });
  }
}

/** 承認前は登録だけを、承認後は在庫と指示書への反映も取り消す */
export async function cancelInspection(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    if (row.status === "APPROVED") {
      if (context.actor && !context.actor.permissions.has("inspections.approve")) {
        throw new BusinessError("承認した検査を取り消せるのは、検査を承認できる人だけです。");
      }
      if (row.type === "IN_PROCESS" && row.defectQuantity.gt(0)) {
        await applyProgress(tx, context, row.productionOrderId!, {
          operationId: row.operationId!,
          good: row.defectQuantity,
          defect: row.defectQuantity.neg(),
        });
      }
      if (row.type === "FINAL") {
        const productionOrderId = row.productionOrderId!;
        await revertCompletion(tx, context, productionOrderId, "最終検査待ちに戻しました");
        await restoreConsumption(tx, productionOrderId, row.id);
      }
      await reverseMovements(
        tx,
        context,
        { inspectionId: row.id },
        { movedOn: businessToday(nowOf(context)), reason: `${row.number} の取消: ${reason}` },
      );
      if (row.type === "RECEIVING") await cancelInspectionReturn(tx, context, row.id, `${row.number} の取消: ${reason}`);
    }
    await transition(tx, context, row, {
      from: ["PENDING", "APPROVED"],
      to: "CANCELLED",
      invalid: "承認待ちか承認済の検査だけ取り消せます。",
      verb: "を取り消しました",
      data: { cancelReason: reason },
      details: { 取消理由: reason },
    });
  });
}
