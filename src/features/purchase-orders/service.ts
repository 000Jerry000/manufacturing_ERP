import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { materialSpecification } from "@/features/lookup/options";
import { applyProgress, inputQuantityOf, loadProductionForUpdate } from "@/features/production/progress";
import { PURCHASE_ORDER_AUDIT_COLUMNS } from "@/features/purchase-orders/columns";
import { type PurchaseOrderDetail, hasReceived, purchaseOrderInclude } from "@/features/purchase-orders/queries";
import {
  PURCHASE_ORDER_STATUS,
  PURCHASE_TAX_ROUNDING,
  type PurchaseOrderFormValues,
  type PurchaseOrderInput,
  purchaseOrderSchema,
} from "@/features/purchase-orders/schema";
import type { OrderRequestLinesInput } from "@/features/purchase-requests/schema";
import type { ReorderLine } from "@/features/replenishment/schema";
import { claimSuggestions } from "@/features/replenishment/service";
import { loadFlowSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import type { ProductionOrderStatus, PurchaseOrderStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { EMPTY_LINE, type LineValues } from "@/lib/document-lines";
import { businessToday, formatDecimal, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { lineAmount, summarizeTax, toDecimal } from "@/lib/money";
import {
  assertNotSelfApproval,
  assertStatus,
  notifyApprovers,
  notifyRequester,
} from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { assertLineQuantity, auditStatusChange, describeLines, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

type Target = { id: string; version: number };

const labelOf = (row: { number: string; supplier: { name: string } }) => `${row.number} ${row.supplier.name}`;
const hrefOf = (id: string) => `/purchase-orders/${id}`;

const describeOrder = (row: PurchaseOrderDetail) => ({
  ...describe(PURCHASE_ORDER_AUDIT_COLUMNS, row),
  ...describeLines(row.lines),
});

async function buildData(tx: Prisma.TransactionClient, input: PurchaseOrderInput, current?: PurchaseOrderDetail) {
  const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier || (!supplier.isActive && supplier.id !== current?.supplierId)) {
    const message = "取引中の仕入先を選択してください。";
    throw new BusinessError(message, { supplierId: message });
  }
  const itemIds = input.lines.flatMap((line) => line.itemId ?? []);
  const materials = await tx.material.findMany({ where: { itemId: { in: itemIds } }, include: { item: true } });
  const requestLineOf = await resolveRequestLines(tx, input.lines, current);
  const lines = [];
  for (const [index, line] of input.lines.entries()) {
    const fail = (message: string) => {
      throw new BusinessError(`${index + 1}行目: ${message}。`, { [`lines.${index}.itemId`]: message });
    };
    const material = materials.find((row) => row.itemId === line.itemId);
    const isCurrent = current?.lines.some((row) => row.itemId === line.itemId);
    if (line.itemId && !material) fail("選択した材料が見つかりません");
    if (material && !material.item.isActive && !isCurrent) fail("使用停止の材料は選択できません");
    if (material && material.item.unit !== line.unit) {
      fail(`在庫の単位(${material.item.unit})と同じ単位で発注してください`);
    }
    assertLineQuantity(line, index);
    if ((input.type === "SUBCONTRACT") !== Boolean(line.operationId)) {
      throw new BusinessError("外注加工の発注は、「外注の手配」から作成してください。");
    }
    if (line.operationId) await assertOrderableOperation(tx, line.operationId, line.quantity, current?.id);
    lines.push({
      ...line,
      lineNumber: index + 1,
      requestLineId: requestLineOf(line),
      name: material?.item.name ?? line.name,
      amount: lineAmount(line.quantity, line.unitPrice).toString(),
      dueDate: fromIsoDate(line.dueDate),
    });
  }
  const isSubcontract = input.type === "SUBCONTRACT";
  const productionOrderId = isSubcontract ? null : input.productionOrderId;
  if (productionOrderId && productionOrderId !== current?.productionOrderId) {
    const target = await tx.productionOrder.findUnique({ where: { id: productionOrderId } });
    if (!target || !isOpenProduction(target)) {
      const message = "製造が終わっていない指示書を選択してください。";
      throw new BusinessError(message, { productionOrderId: message });
    }
  }
  const tax = summarizeTax(lines, PURCHASE_TAX_ROUNDING);
  return {
    header: {
      type: input.type,
      supplierId: input.supplierId,
      orderDate: fromIsoDate(input.orderDate),
      productionOrderId,
      deliveryPlace: input.deliveryPlace,
      suppliedItems: isSubcontract ? input.suppliedItems : "",
      workInstructions: isSubcontract ? input.workInstructions : "",
      notes: input.notes,
      internalNotes: input.internalNotes,
      subtotal: tax.subtotal.toString(),
      taxAmount: tax.taxAmount.toString(),
      totalAmount: tax.totalAmount.toString(),
    },
    lines,
  };
}

const isOpenProduction = ({ status }: { status: ProductionOrderStatus }) =>
  status !== "COMPLETED" && status !== "CANCELLED";

/** 完成した指示書の原価は確定しているため、あとから発注しても加わらない。注文する前に、対象を確かめる */
function assertProductionOpen({ productionOrder }: PurchaseOrderDetail) {
  if (!productionOrder || isOpenProduction(productionOrder)) return;
  throw new BusinessError(
    `対象の指示書「${productionOrder.number}」の製造は終わっています。発注を編集し、対象の指示書を直してください。`,
  );
}

/**
 * 購買依頼との結び付きを確かめる。同じ依頼を二重に発注しないよう、依頼の行をロックする。
 * 依頼と違う材料に変えた行では、結び付きを外す。依頼した材料は、発注待ちに戻る。
 */
async function resolveRequestLines(
  tx: Prisma.TransactionClient,
  lines: PurchaseOrderInput["lines"],
  current?: PurchaseOrderDetail,
) {
  const where = { id: { in: lines.flatMap((line) => line.requestLineId ?? []) } };
  const found = await tx.purchaseRequestLine.findMany({ where, select: { purchaseRequestId: true } });
  for (const id of [...new Set(found.map((row) => row.purchaseRequestId))].toSorted()) {
    await lockRow(tx, "purchase_requests", id);
  }
  const requested = await tx.purchaseRequestLine.findMany({
    where,
    include: {
      purchaseRequest: true,
      orderLines: {
        where: { purchaseOrderId: { not: current?.id }, purchaseOrder: { status: { not: "CANCELLED" } } },
        include: { purchaseOrder: true },
      },
    },
  });
  const used = new Set<string>();
  return (line: PurchaseOrderInput["lines"][number]) => {
    const row = requested.find((item) => item.id === line.requestLineId);
    if (!row || row.itemId !== line.itemId || used.has(row.id)) return null;
    used.add(row.id);
    const label = `購買依頼「${row.purchaseRequest.number}」の${row.lineNumber}行目(${row.name})`;
    const [other] = row.orderLines;
    if (other) throw new BusinessError(`${label}は、発注「${other.purchaseOrder.number}」で手配しています。`);
    const isLinked = current?.lines.some((item) => item.requestLineId === row.id);
    if (!isLinked && row.purchaseRequest.status !== "APPROVED") {
      throw new BusinessError(`${label}は、発注を待っている状態ではありません。画面を再読み込みしてください。`);
    }
    return row.id;
  };
}

/** 同じ工程を二重に発注しないよう、指示書の行をロックして確認する */
async function assertOrderableOperation(
  tx: Prisma.TransactionClient,
  operationId: string,
  quantity: string,
  currentOrderId?: string,
) {
  const found = await tx.productionOrderOperation.findUnique({ where: { id: operationId } });
  if (!found?.isOutsourced) throw new BusinessError("対象の外注工程が見つかりません。");
  await lockRow(tx, "production_orders", found.productionOrderId);
  const order = await tx.productionOrder.findUniqueOrThrow({ where: { id: found.productionOrderId } });
  assertStatus(order.status, ["RELEASED", "IN_PROGRESS"], "指示書を発行した工程だけ、外注へ発注できます。");
  if (toDecimal(quantity).gt(toDecimal(order.quantity))) {
    throw new BusinessError(`製造数(${formatDecimal(order.quantity)})を超えて発注することはできません。`);
  }
  const existing = await tx.purchaseOrderLine.findFirst({
    where: {
      operationId,
      purchaseOrderId: { not: currentOrderId },
      purchaseOrder: { status: { not: "CANCELLED" } },
    },
    include: { purchaseOrder: true },
  });
  if (existing) {
    throw new BusinessError(`この工程は、発注「${existing.purchaseOrder.number}」で手配しています。`);
  }
}

async function createIn(tx: Prisma.TransactionClient, context: ServiceContext, input: PurchaseOrderInput) {
  const { header, lines } = await buildData(tx, input);
  const row = await tx.purchaseOrder.create({
    data: {
      ...header,
      number: await nextDocumentNumber(tx, "PO", input.orderDate),
      createdAt: context.now,
      createdById: context.actor?.id,
      lines: { create: lines },
    },
    include: purchaseOrderInclude,
  });
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "purchaseOrder",
    entityId: row.id,
    entityLabel: labelOf(row),
    summary: `発注「${labelOf(row)}」を登録しました`,
    changes: diffDescriptions({}, describeOrder(row)),
  });
  return { id: row.id, number: row.number };
}

export async function createPurchaseOrder(context: ServiceContext, input: PurchaseOrderInput) {
  return db.$transaction((tx) => createIn(tx, context, input));
}

/** 仕入先ごとに、1 件ずつ発注書を作る */
async function createPerSupplier(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  groups: Map<string, LineValues[]>,
  internalNotes: (lines: LineValues[]) => string,
) {
  const company = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  const created = [];
  for (const [supplierId, lines] of groups) {
    const values = {
      type: "MATERIAL",
      supplierId,
      orderDate: businessToday(nowOf(context)),
      deliveryPlace: company.address,
      notes: "",
      internalNotes: internalNotes(lines),
      lines,
    } as PurchaseOrderFormValues;
    created.push(await createIn(tx, context, purchaseOrderSchema.parse(values)));
  }
  return created;
}

/** 手配の提案で選んだ材料を、標準仕入先ごとにまとめて発注書にする */
export async function orderShortages(context: ServiceContext, requested: ReorderLine[]) {
  return db.$transaction(async (tx) => {
    const { lines: claimed } = await claimSuggestions(tx, context, requested);
    const missing = claimed.find(({ material }) => !material.defaultSupplier?.isActive);
    if (missing) {
      throw new BusinessError(
        `材料「${missing.material.item.name}」に取引中の標準仕入先がありません。材料の登録内容を確認してください。`,
      );
    }
    const groups = new Map<string, LineValues[]>();
    for (const { material, quantity, suggestion } of claimed) {
      const lines = groups.get(material.defaultSupplierId!) ?? [];
      groups.set(material.defaultSupplierId!, lines);
      lines.push({
        ...EMPTY_LINE,
        itemId: material.itemId,
        specification: materialSpecification(material),
        quantity,
        unit: material.item.unit,
        unitPrice: material.item.standardCost.toString(),
        dueDate: suggestion.dueDate,
      });
    }
    return createPerSupplier(tx, context, groups, () => "手配の提案から作成");
  });
}

/** 承認された購買依頼の明細を、選んだ仕入先ごとにまとめて発注書にする */
export async function orderRequestLines(context: ServiceContext, input: OrderRequestLinesInput["lines"]) {
  return db.$transaction(async (tx) => {
    const requested = await tx.purchaseRequestLine.findMany({
      where: { id: { in: input.map((line) => line.id) } },
      include: { item: true, purchaseRequest: true },
      orderBy: [{ purchaseRequest: { number: "asc" } }, { lineNumber: "asc" }],
    });
    if (requested.length !== input.length) {
      throw new BusinessError("選択した購買依頼が見つかりません。画面を再読み込みしてください。");
    }
    const waiting = requested.find((row) => row.purchaseRequest.status !== "APPROVED");
    if (waiting) throw new BusinessError(`購買依頼「${waiting.purchaseRequest.number}」は、承認済ではありません。`);
    const today = businessToday(nowOf(context));
    const calendar = await loadCalendar(tx);
    const groups = new Map<string, LineValues[]>();
    const numbers = new Map<string, string>();
    for (const row of requested) {
      const { supplierId } = input.find((line) => line.id === row.id)!;
      const earliest = calendar.shift(today, row.item?.leadTimeDays ?? 0);
      const desired = toIsoDate(row.desiredDate);
      const lines = groups.get(supplierId) ?? [];
      groups.set(supplierId, lines);
      numbers.set(row.id, row.purchaseRequest.number);
      lines.push({
        ...EMPTY_LINE,
        itemId: row.itemId ?? "",
        requestLineId: row.id,
        name: row.name,
        specification: row.specification,
        quantity: row.quantity.toString(),
        unit: row.unit,
        unitPrice: row.unitPrice.toString(),
        dueDate: desired > earliest ? desired : earliest,
        notes: row.notes,
      });
    }
    return createPerSupplier(tx, context, groups, (lines) => {
      const sources = [...new Set(lines.map((line) => numbers.get(line.requestLineId!)))];
      return `購買依頼 ${sources.join("、")} から作成`;
    });
  });
}

/** 外注工程の発注書を作る */
export async function orderOperation(context: ServiceContext, operationId: string) {
  return db.$transaction(async (tx) => {
    const operation = await tx.productionOrderOperation.findUnique({
      where: { id: operationId },
      include: {
        process: true,
        productionOrder: {
          include: { item: { include: { product: true } }, operations: { orderBy: { sequence: "asc" } } },
        },
      },
    });
    if (!operation) throw new BusinessError("対象の外注工程が見つかりません。");
    if (!operation.supplierId) {
      throw new BusinessError(
        `工程「${operation.process.name}」の外注先が決まっていません。${
          operation.productionOrder.hasOwnSteps
            ? "指示書を未発行に戻し、工程の外注先を選んでください。"
            : "工程マスタで標準の外注先を登録してください。"
        }`,
      );
    }
    const { item, operations } = operation.productionOrder;
    // 前の工程が終わっていれば、不良を除いた数だけを外注に出す
    const previous = operations.findLast((row) => row.sequence < operation.sequence);
    const quantity =
      previous?.status === "COMPLETED" ? previous.goodQuantity : operation.productionOrder.quantity;
    const today = businessToday(nowOf(context));
    // 予定より遅れて発注するときは、外注の日数を考えて届く見込みの日を納期にする
    const earliest = (await loadCalendar(tx)).shift(today, operation.plannedDays);
    const plannedEnd = toIsoDate(operation.plannedEnd);
    const company = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const values = {
      type: "SUBCONTRACT",
      supplierId: operation.supplierId,
      orderDate: today,
      deliveryPlace: company.address,
      workInstructions: operation.notes,
      notes: "",
      internalNotes: "",
      lines: [
        {
          ...EMPTY_LINE,
          operationId,
          name: `${item.name} ${operation.process.name}`.slice(0, 100),
          specification: [item.product?.drawingNumber, operation.productionOrder.number].filter(Boolean).join(" "),
          quantity: quantity.toString(),
          unit: item.unit,
          unitPrice: operation.outsourceUnitPrice.toString(),
          dueDate: plannedEnd > earliest ? plannedEnd : earliest,
        },
      ],
    } as PurchaseOrderFormValues;
    return createIn(tx, context, purchaseOrderSchema.parse(values));
  });
}

export async function updatePurchaseOrder(
  context: ServiceContext,
  { id, version }: Target,
  input: PurchaseOrderInput,
) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, { id, version });
    assertStatus(before.status, ["DRAFT"], "作成中の発注だけ編集できます。");
    if (before.type !== input.type) throw new BusinessError("発注の区分は変更できません。");
    const { header, lines } = await buildData(tx, input, before);
    await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
    const after = await tx.purchaseOrder.update({
      where: { id },
      data: { ...header, version: { increment: 1 }, lines: { create: lines } },
      include: purchaseOrderInclude,
    });
    const beforeText = describeOrder(before);
    const changes = diffDescriptions(beforeText, withRemovedLabels(beforeText, describeOrder(after)));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "purchaseOrder",
      entityId: id,
      entityLabel: labelOf(after),
      summary: `発注「${labelOf(after)}」を変更しました`,
      changes,
    });
  });
}

export async function removePurchaseOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["DRAFT"], "作成中の発注だけ削除できます。");
    await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: row.id } });
    await tx.purchaseOrder.delete({ where: { id: row.id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "purchaseOrder",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `発注「${labelOf(row)}」を削除しました`,
      changes: removedDescription(describeOrder(row)),
    });
  });
}

async function findForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  await lockRow(tx, "purchase_orders", id, version);
  return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: purchaseOrderInclude });
}

type Transition = {
  from: readonly PurchaseOrderStatus[];
  to: PurchaseOrderStatus;
  invalid: string;
  verb: string;
  data?: Prisma.PurchaseOrderUncheckedUpdateInput;
  details?: Record<string, string>;
  before?: (row: PurchaseOrderDetail) => void;
  after?: (tx: Prisma.TransactionClient, row: PurchaseOrderDetail) => Promise<void>;
};

async function transition(context: ServiceContext, target: Target, options: Transition) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, options.from, options.invalid);
    options.before?.(row);
    await tx.purchaseOrder.update({
      where: { id: row.id },
      data: { ...options.data, status: options.to, version: { increment: 1 } },
    });
    await auditStatusChange(tx, context, {
      entityType: "purchaseOrder",
      entityId: row.id,
      label: labelOf(row),
      summary: `発注「${labelOf(row)}」を${options.verb}`,
      before: PURCHASE_ORDER_STATUS[row.status].label,
      after: PURCHASE_ORDER_STATUS[options.to].label,
      details: options.details,
    });
    await options.after?.(tx, row);
  });
}

export const requestPurchaseOrderApproval = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["DRAFT"],
    to: "PENDING",
    invalid: "作成中の発注だけ承認を申請できます。",
    verb: "承認申請しました",
    data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    before: assertProductionOpen,
    after: (tx, row) =>
      notifyApprovers(tx, context, "purchaseOrders.approve", {
        title: "発注の承認依頼があります",
        body: `${labelOf(row)}(${formatYen(row.totalAmount)})`,
        href: hrefOf(row.id),
      }),
  });

/** 承認を省く設定のときに、担当者がそのまま発注する */
export async function placePurchaseOrder(context: ServiceContext, target: Target) {
  if ((await loadFlowSetting(db)).requiresPurchaseApproval) {
    throw new BusinessError("発注には承認が必要です。承認を申請してください。");
  }
  return transition(context, target, {
    from: ["DRAFT"],
    to: "ORDERED",
    invalid: "作成中の発注だけ確定できます。",
    verb: "確定し、発注済にしました",
    data: { rejectionReason: "" },
    before: assertProductionOpen,
  });
}

export const withdrawPurchaseOrder = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "DRAFT",
    invalid: "承認待ちの発注だけ申請を取り下げられます。",
    verb: "申請取り下げしました",
    data: { requestedById: null },
  });

export const approvePurchaseOrder = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "ORDERED",
    invalid: "承認待ちの発注だけ承認できます。",
    verb: "承認し、発注済にしました",
    data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
    before: (row) => {
      assertNotSelfApproval(context, row.requestedById);
      assertProductionOpen(row);
    },
    after: (tx, row) =>
      notifyRequester(tx, context, row.requestedById, {
        title: "発注が承認されました",
        body: `${labelOf(row)} 注文書を仕入先へ送付してください。`,
        href: hrefOf(row.id),
      }),
  });

export const rejectPurchaseOrder = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "DRAFT",
    invalid: "承認待ちの発注だけ差し戻せます。",
    verb: "差し戻しました",
    data: { rejectionReason: reason },
    details: { 差し戻し理由: reason },
    after: (tx, row) =>
      notifyRequester(tx, context, row.requestedById, {
        title: "発注が差し戻されました",
        body: `${labelOf(row)} 理由: ${reason}`.slice(0, 500),
        href: hrefOf(row.id),
      }),
  });

export const cancelPurchaseOrder = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["PENDING", "ORDERED"],
    to: "CANCELLED",
    invalid: "承認待ちと発注済の発注だけ取り消せます。",
    verb: "取り消しました",
    data: { closeReason: reason },
    details: { 取消理由: reason },
    before: (row) => {
      if (hasReceived(row)) {
        throw new BusinessError("既に入荷しているため取り消せません。残りが不要な場合は、打ち切ってください。");
      }
    },
  });

/** 残りの入荷を待たずに終わらせる。外注加工では、戻ってこない分を不良として工程を完了する */
export const closePurchaseOrder = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["ORDERED"],
    to: "COMPLETED",
    invalid: "発注済の発注だけ打ち切れます。",
    verb: "打ち切りました",
    data: { closeReason: reason },
    details: { 打ち切りの理由: reason },
    before: (row) => {
      if (!hasReceived(row)) throw new BusinessError("まだ入荷していません。不要な場合は、発注を取り消してください。");
    },
    after: async (tx, row) => {
      for (const { operation } of row.lines) {
        if (operation) await completeOutsourcedOperation(tx, context, operation.productionOrder.id, operation.id);
      }
    },
  });

/** 外注工程を完了にする。前の工程の良品のうち、戻ってこなかった分は不良とする */
export async function completeOutsourcedOperation(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  operationId: string,
) {
  const order = await loadProductionForUpdate(tx, productionOrderId);
  const operation = order.operations.find((row) => row.id === operationId)!;
  const processed = toDecimal(operation.goodQuantity).add(toDecimal(operation.defectQuantity));
  await applyProgress(tx, context, productionOrderId, {
    operationId,
    good: 0,
    defect: inputQuantityOf(order, operationId).sub(processed),
    status: "COMPLETED",
  });
}
