import "server-only";
import { cancelProductionCost, confirmProductionCost } from "@/features/costs/service";
import { INSPECTION_COLUMNS, describeMeasurements, inspectionTarget } from "@/features/inspections/columns";
import { type InspectionDetail, inspectionInclude } from "@/features/inspections/queries";
import { INSPECTION_STATUS, INSPECTION_TYPE_LABELS, type InspectionInput, judgeMeasurement } from "@/features/inspections/schema";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { applyProgress, loadProductionForUpdate } from "@/features/production/progress";
import { productionLabel, transitionProduction } from "@/features/production/service";
import type { Prisma } from "@/generated/prisma/client";
import type { InspectionStatus, InspectionType } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDecimal, fromIsoDate } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import {
  assertNotSelfApproval,
  assertStatus,
  notifyApprovers,
  notifyRequester,
  usersWithPermission,
} from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { auditStatusChange, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { postMovements, reverseMovements } from "@/server/stock";

/**
 * 品質検査。承認すると、結果を在庫と製造指示に反映する。
 *
 * - 受入検査: 不合格の分を在庫から除く
 * - 工程内検査: 工程の良品のうち、不合格の分を不良に変える
 * - 最終検査: 合格の分を完成品として入庫し、製造指示を完成にする
 *
 * 製造指示 → 検査 → 在庫の順にロックする。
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
  /** 検査できる上限。最終検査では、この全数を検査する */
  available: Decimal;
  data: Pick<
    Prisma.InspectionUncheckedCreateInput,
    "goodsReceiptLineId" | "productionOrderId" | "operationId"
  >;
};

/** 検査の対象を確認し、製造指示の場合はロックする */
async function resolveSubject(
  tx: Prisma.TransactionClient,
  type: InspectionType,
  targetId: string,
): Promise<Subject> {
  if (type === "RECEIVING") {
    const line = await tx.goodsReceiptLine.findUnique({
      where: { id: targetId },
      include: { goodsReceipt: true, purchaseOrderLine: { include: { item: true } } },
    });
    const item = line?.purchaseOrderLine.item;
    if (!line || !item) throw new BusinessError("在庫にする品目の入荷だけ、受入検査を登録できます。");
    if (line.goodsReceipt.cancelledAt) throw new BusinessError("取り消した入荷には、受入検査を登録できません。");
    return {
      itemId: item.id,
      unit: item.unit,
      available: toDecimal(line.acceptedQuantity),
      data: { goodsReceiptLineId: line.id },
    };
  }
  const orderId =
    type === "FINAL"
      ? targetId
      : (await tx.productionOrderOperation.findUnique({ where: { id: targetId } }))?.productionOrderId;
  if (!orderId) throw new BusinessError("対象の工程が見つかりません。画面を再読み込みしてください。");
  const order = await loadProductionForUpdate(tx, orderId);
  const base = { itemId: order.itemId, unit: order.item.unit };
  if (type === "FINAL") {
    assertStatus(order.status, ["INSPECTION"], "すべての工程が完了した製造指示だけ、最終検査を登録できます。");
    return { ...base, available: toDecimal(order.operations.at(-1)!.goodQuantity), data: { productionOrderId: order.id } };
  }
  assertStatus(
    order.status,
    ["IN_PROGRESS", "INSPECTION"],
    "製造中の製造指示だけ、工程内検査を登録できます。",
  );
  const operation = order.operations.find((row) => row.id === targetId)!;
  return {
    ...base,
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

async function buildData(tx: Prisma.TransactionClient, context: ServiceContext, input: InspectionInput) {
  const subject = await resolveSubject(tx, input.type, input.targetId);
  const defectQuantity = assertQuantities(subject, input);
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
      quantity: input.quantity,
      defectQuantity: defectQuantity.toString(),
      notes: input.notes,
    },
    measurements: input.measurements.map(({ judgement, ...line }, index) => ({
      ...line,
      lineNumber: index + 1,
      isPassed: judgeMeasurement({ ...line, judgement }),
    })),
    defects: input.defects.map((line, index) => ({ ...line, lineNumber: index + 1 })),
  };
}

const duplicateFinal = () =>
  new BusinessError("この製造指示の最終検査は、既に登録されています。画面を再読み込みしてください。");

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
      if (isUniqueViolation(error)) throw duplicateFinal();
      throw error;
    });
}

/** 製造指示がある場合は先にロックし、検査の行をロックして読み込む */
async function findForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  const found = await tx.inspection.findUnique({ where: { id } });
  if (!found) throw new BusinessError("対象の検査が見つかりません。削除された可能性があります。");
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
    const { header, measurements, defects } = await buildData(tx, context, input);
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
    await tx.inspectionMeasurement.deleteMany({ where: { inspectionId: row.id } });
    await tx.inspectionDefect.deleteMany({ where: { inspectionId: row.id } });
    await tx.inspection.delete({ where: { id: row.id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "inspection",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `${INSPECTION_TYPE_LABELS[row.type]}「${labelOf(row)}」を削除しました`,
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

export async function approveInspection(context: ServiceContext, target: Target) {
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
    if (row.type === "FINAL") await completeProduction(tx, context, row);
    else if (row.defectQuantity.gt(0)) await applyDefects(tx, context, row);
    await notifyRequester(tx, context, row.requestedById, notice(row, "検査が承認されました"));
  });
}

/** 受入検査と工程内検査の不合格を、在庫または工程の数量に反映する */
async function applyDefects(tx: Prisma.TransactionClient, context: ServiceContext, row: InspectionDetail) {
  if (row.type === "IN_PROCESS") {
    await applyProgress(tx, context, row.productionOrderId!, {
      operationId: row.operationId!,
      good: row.defectQuantity.neg(),
      defect: row.defectQuantity,
    });
    return;
  }
  await postMovements(tx, context, [
    {
      type: "ADJUSTMENT",
      itemId: row.itemId,
      warehouseId: row.warehouseId!,
      movedOn: businessToday(nowOf(context)),
      quantity: row.defectQuantity.neg(),
      reason: `${row.number} 受入検査で不合格`,
      inspectionId: row.id,
    },
  ]);
}

/** 合格した分を標準原価で入庫し、製造指示を完成にする。実際の原価との差は、製造原価の画面で確認する */
async function completeProduction(tx: Prisma.TransactionClient, context: ServiceContext, row: InspectionDetail) {
  const order = await tx.productionOrder.findUniqueOrThrow({
    where: { id: row.productionOrderId! },
    include: { item: true, salesOrderLine: true, materials: { include: { item: true } } },
  });
  const unissued = order.materials.find((line) => line.issuedQuantity.isZero() && line.requiredQuantity.gt(0));
  if (unissued) {
    throw new BusinessError(
      `部材「${unissued.item.code} ${unissued.item.name}」の出庫が登録されていません。使った数を出庫してから承認してください。`,
    );
  }
  const passed = row.quantity.sub(row.defectQuantity);
  if (passed.gt(0)) {
    await postMovements(tx, context, [
      {
        type: "PRODUCTION",
        itemId: order.itemId,
        warehouseId: row.warehouseId!,
        movedOn: businessToday(nowOf(context)),
        quantity: passed,
        unitCost: order.item.standardCost,
        reason: `${productionLabel(order)} の完成`,
        productionOrderId: order.id,
        inspectionId: row.id,
      },
    ]);
  }
  await transitionProduction(tx, context, order, {
    from: ["INSPECTION"],
    to: "COMPLETED",
    invalid: "最終検査待ちの製造指示ではありません。",
    verb: "完成にしました",
    data: { completedQuantity: passed, completedAt: nowOf(context) },
    details: { 完成数: `${formatDecimal(passed)}${order.item.unit}` },
  });
  await confirmProductionCost(tx, context, order.id);
  if (passed.lt(order.quantity) && order.createdById && order.createdById !== context.actor?.id) {
    await notify(tx, context, [order.createdById], {
      title: "完成数が製造数を下回りました",
      body: `${productionLabel(order)}: 製造数 ${formatDecimal(order.quantity)}${order.item.unit}、完成数 ${formatDecimal(passed)}${order.item.unit}`,
      href: `/production-orders/${order.id}`,
    });
  }
  if (order.salesOrderLine && passed.gt(0)) {
    const shippers = await usersWithPermission(tx, "shipments.edit");
    await notify(
      tx,
      context,
      shippers.filter((id) => id !== context.actor?.id),
      {
        title: "受注した製品が完成しました",
        body: `${productionLabel(order)}: ${formatDecimal(passed)}${order.item.unit}`,
        href: `/shipments/new?order=${order.salesOrderLine.salesOrderId}`,
      },
    );
  }
}

/** 承認前は登録だけを、承認後は在庫と製造指示への反映も取り消す */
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
        const order = await tx.productionOrder.findUniqueOrThrow({
          where: { id: row.productionOrderId! },
          include: { item: true },
        });
        await transitionProduction(tx, context, order, {
          from: ["COMPLETED"],
          to: "INSPECTION",
          invalid: "完成した製造指示ではありません。",
          verb: "最終検査待ちに戻しました",
          data: { completedQuantity: 0, completedAt: null },
        });
        await cancelProductionCost(tx, context, order.id);
      }
      await reverseMovements(
        tx,
        context,
        { inspectionId: row.id },
        { movedOn: businessToday(nowOf(context)), reason: `${row.number} の取消: ${reason}` },
      );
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
