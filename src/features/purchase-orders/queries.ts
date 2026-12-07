import "server-only";
import type { PurchaseOrderListParams } from "@/features/purchase-orders/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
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
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      item: { include: { material: true } },
      operation: { select: { id: true, sequence: true, productionOrder: { select: { id: true, number: true } } } },
    },
  },
  receipts: {
    orderBy: { number: "asc" },
    select: { id: true, number: true, receiptDate: true, cancelledAt: true },
  },
} satisfies Prisma.PurchaseOrderInclude;

export type PurchaseOrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof listInclude }>;
export type PurchaseOrderDetail = Prisma.PurchaseOrderGetPayload<{ include: typeof purchaseOrderInclude }>;

/** 発注済のうち、納期を過ぎても入荷が残っているもの */
export const latePurchaseOrders = (today = businessToday()): Prisma.PurchaseOrderWhereInput => ({
  status: "ORDERED",
  lines: {
    some: { dueDate: { lt: fromIsoDate(today) }, receivedQuantity: { lt: db.purchaseOrderLine.fields.quantity } },
  },
});

function whereOf({ q, status, type, dueFrom, dueTo }: PurchaseOrderListParams): Prisma.PurchaseOrderWhereInput {
  const dueDate = dateRange(dueFrom, dueTo);
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
        { lines: { some: { name: { contains: q, mode: "insensitive" } } } },
      ],
    }),
    AND: status === "LATE" ? latePurchaseOrders() : status === "ALL" ? {} : { status },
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

/** まだ発注していない外注工程。予定の早い順 */
export async function listOperationsToOrder() {
  return db.productionOrderOperation.findMany({
    where: {
      isOutsourced: true,
      status: { not: "COMPLETED" },
      productionOrder: { status: { in: ["RELEASED", "IN_PROGRESS"] } },
      purchaseOrderLines: { none: { purchaseOrder: { status: { not: "CANCELLED" } } } },
    },
    orderBy: [{ plannedStart: "asc" }, { id: "asc" }],
    include: {
      process: { select: { name: true } },
      supplier: { select: { id: true, name: true } },
      productionOrder: { include: { item: { select: { code: true, name: true, unit: true } } } },
    },
  });
}

/** 入荷の進み具合。line-progress の関数に渡す */
export const receiptProgress = (
  lines: Pick<PurchaseOrderRow["lines"][number], "dueDate" | "quantity" | "receivedQuantity">[],
) => lines.map((line) => ({ ...line, done: line.receivedQuantity }));
