import "server-only";
import { itemLocations } from "@/features/locations/queries";
import type { PurchaseOrderListParams } from "@/features/purchase-orders/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { sum } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で purchaseOrders.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要 */

const listInclude = {
  supplier: { select: { id: true, code: true, name: true } },
  createdBy: { select: { name: true } },
  lines: { select: { dueDate: true, quantity: true, receivedQuantity: true } },
} satisfies Prisma.PurchaseOrderInclude;

export const purchaseOrderInclude = {
  supplier: true,
  productionOrder: {
    select: { id: true, number: true, status: true, item: { select: { code: true, name: true } } },
  },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      item: { include: { material: true, locations: itemLocations } },
      operation: {
        select: {
          id: true,
          sequence: true,
          process: { select: { name: true } },
          productionOrder: {
            select: {
              id: true,
              number: true,
              item: { select: { code: true, name: true, product: { select: { drawingNumber: true } } } },
            },
          },
        },
      },
      requestLine: { select: { purchaseRequest: { select: { id: true, number: true } } } },
      receiptLines: {
        where: { goodsReceipt: { cancelledAt: null } },
        select: {
          rejectedQuantity: true,
          returnLines: { where: { purchaseReturn: { cancelledAt: null } }, select: { quantity: true } },
        },
      },
    },
  },
  receipts: {
    orderBy: { number: "asc" },
    include: {
      lines: { include: { purchaseOrderLine: { select: { name: true, unit: true } } }, orderBy: { lineNumber: "asc" } },
      returns: { orderBy: { number: "asc" } },
    },
  },
} satisfies Prisma.PurchaseOrderInclude;

export type PurchaseOrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof listInclude }>;
export type PurchaseOrderDetail = Prisma.PurchaseOrderGetPayload<{ include: typeof purchaseOrderInclude }>;

/** 受け入れた記録があるか。代替品を待って発注残に戻した分も、入荷したものとして扱う */
export const hasReceived = (order: PurchaseOrderDetail) =>
  order.receipts.some((receipt) => !receipt.cancelledAt && receipt.lines.some((line) => !line.acceptedQuantity.isZero()));

/** 発注済のうち、納期を過ぎても入荷が残っているもの */
export const latePurchaseOrders = (today = businessToday()): Prisma.PurchaseOrderWhereInput => ({
  status: "ORDERED",
  lines: {
    some: { dueDate: { lt: fromIsoDate(today) }, receivedQuantity: { lt: db.purchaseOrderLine.fields.quantity } },
  },
});

function statusWhere(status: PurchaseOrderListParams["status"]): Prisma.PurchaseOrderWhereInput {
  if (status === "ALL") return {};
  if (status === "LATE") return latePurchaseOrders();
  if (status === "PARTIAL") return { status: "ORDERED", lines: { some: { receivedQuantity: { gt: 0 } } } };
  return { status };
}

function whereOf(params: PurchaseOrderListParams): Prisma.PurchaseOrderWhereInput {
  const { q, supplier, status, type, dueFrom, dueTo } = params;
  const dueDate = dateRange(dueFrom, dueTo);
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
        { lines: { some: { name: { contains: q, mode: "insensitive" } } } },
      ],
    }),
    AND: statusWhere(status),
    ...(supplier !== "ALL" && { supplierId: supplier }),
    ...(type !== "ALL" && { type }),
    ...(dueDate && { lines: { some: { dueDate } } }),
  };
}

const orderOf = ({ sort, dir }: PurchaseOrderListParams): Prisma.PurchaseOrderOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listPurchaseOrders(params: PurchaseOrderListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.purchaseOrder.count({ where }),
    db.purchaseOrder.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listPurchaseOrdersForExport(params: PurchaseOrderListParams) {
  return db.purchaseOrder.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getPurchaseOrder(id: string) {
  return db.purchaseOrder.findUnique({ where: { id }, include: purchaseOrderInclude });
}

const OPERATIONS_TO_ORDER = {
  isOutsourced: true,
  status: { not: "COMPLETED" },
  productionOrder: { status: { in: ["RELEASED", "IN_PROGRESS"] } },
  purchaseOrderLines: { none: { purchaseOrder: { status: { not: "CANCELLED" } } } },
} satisfies Prisma.ProductionOrderOperationWhereInput;

export const countOperationsToOrder = () => db.productionOrderOperation.count({ where: OPERATIONS_TO_ORDER });

/** まだ発注していない外注工程。予定の早い順 */
export async function listOperationsToOrder() {
  return db.productionOrderOperation.findMany({
    where: OPERATIONS_TO_ORDER,
    orderBy: [{ plannedStart: "asc" }, { id: "asc" }],
    include: {
      process: { select: { name: true } },
      supplier: { select: { id: true, name: true } },
      productionOrder: { include: { item: { select: { code: true, name: true, unit: true } } } },
    },
  });
}

/** 指示書のために、まだ発注していない材料。対象にできない指示書では null */
export async function materialsToOrder(productionOrderId: string) {
  const order = await db.productionOrder.findFirst({
    where: { id: productionOrderId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    include: {
      item: { select: { code: true, name: true } },
      materials: {
        orderBy: { lineNumber: "asc" },
        include: { item: { include: { material: { include: { defaultSupplier: true } } } } },
      },
      purchaseOrders: {
        where: { status: { not: "CANCELLED" } },
        select: { lines: { select: { itemId: true, quantity: true } } },
      },
    },
  });
  if (!order) return null;
  const ordered = order.purchaseOrders.flatMap((row) => row.lines);
  const remaining = new Map(
    order.materials.map((line) => [
      line.itemId,
      line.requiredQuantity.sub(sum(ordered.filter((row) => row.itemId === line.itemId).map((row) => row.quantity))),
    ]),
  );
  return {
    order,
    materials: order.materials.flatMap(({ item: { material, ...item } }) =>
      material && item.isActive && remaining.get(item.id)!.gt(0) ? [{ ...material, item }] : [],
    ),
    quantityOf: (itemId: string) => remaining.get(itemId)!.toString(),
  };
}

/** 入荷の進み具合。line-progress の関数に渡す */
export const receiptProgress = (
  lines: Pick<PurchaseOrderRow["lines"][number], "dueDate" | "quantity" | "receivedQuantity">[],
) => lines.map((line) => ({ ...line, done: line.receivedQuantity }));
