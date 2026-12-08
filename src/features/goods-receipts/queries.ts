import "server-only";
import type { ExpectedReceiptListParams, GoodsReceiptListParams } from "@/features/goods-receipts/schema";
import { itemLocations } from "@/features/locations/queries";
import { returnableInclude } from "@/features/purchase-returns/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で goodsReceipts.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要 */

export const goodsReceiptInclude = {
  supplier: { select: { id: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  purchaseOrder: { select: { id: true, number: true, type: true } },
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  returns: { orderBy: { number: "asc" } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      ...returnableInclude,
      purchaseOrderLine: {
        include: {
          item: { select: { id: true, code: true, locations: itemLocations } },
          operation: { select: { id: true, productionOrder: { select: { id: true, number: true } } } },
        },
      },
    },
  },
} satisfies Prisma.GoodsReceiptInclude;

export type GoodsReceiptDetail = Prisma.GoodsReceiptGetPayload<{ include: typeof goodsReceiptInclude }>;

/** 受入時に返した分か、受け入れたあとに返品した分がある入荷 */
const withReturns: Prisma.GoodsReceiptWhereInput = {
  cancelledAt: null,
  OR: [{ lines: { some: { rejectedQuantity: { gt: 0 } } } }, { returns: { some: { cancelledAt: null } } }],
};

const statusFilter = {
  ALL: {},
  ACTIVE: { cancelledAt: null },
  RETURNED: withReturns,
  CANCELLED: { cancelledAt: { not: null } },
} satisfies Record<GoodsReceiptListParams["status"], Prisma.GoodsReceiptWhereInput>;

function whereOf(params: GoodsReceiptListParams): Prisma.GoodsReceiptWhereInput {
  const { q, supplier, warehouse, status, from, to } = params;
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { deliveryNoteNumber: { contains: halfWidth, mode: "insensitive" } },
        { purchaseOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
        { lines: { some: { purchaseOrderLine: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    }),
    AND: statusFilter[status],
    ...(supplier !== "ALL" && { supplierId: supplier }),
    ...(warehouse !== "ALL" && { warehouseId: warehouse }),
    receiptDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: GoodsReceiptListParams): Prisma.GoodsReceiptOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listGoodsReceipts(params: GoodsReceiptListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.goodsReceipt.count({ where }),
    db.goodsReceipt.findMany({ where, include: goodsReceiptInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 出力は明細ごとの行にする */
export async function listGoodsReceiptLinesForExport(params: GoodsReceiptListParams) {
  const receipts = await db.goodsReceipt.findMany({
    where: whereOf(params),
    include: goodsReceiptInclude,
    orderBy: orderOf(params),
  });
  return receipts.flatMap((receipt) => receipt.lines.map((line) => ({ receipt, line })));
}

export type GoodsReceiptLineRow = Awaited<ReturnType<typeof listGoodsReceiptLinesForExport>>[number];

export async function getGoodsReceipt(id: string) {
  return db.goodsReceipt.findUnique({ where: { id }, include: goodsReceiptInclude });
}

// ---- 入荷予定 ----

const expectedInclude = {
  item: { select: { id: true, code: true } },
  purchaseOrder: {
    select: {
      id: true,
      number: true,
      type: true,
      orderDate: true,
      supplier: { select: { code: true, name: true } },
    },
  },
} satisfies Prisma.PurchaseOrderLineInclude;

/** 発注済で、まだ届いていない明細 */
function expectedWhere(params: ExpectedReceiptListParams): Prisma.PurchaseOrderLineWhereInput {
  const { q, supplier, type, due } = params;
  const halfWidth = q.normalize("NFKC");
  const today = businessToday();
  return {
    receivedQuantity: { lt: db.purchaseOrderLine.fields.quantity },
    purchaseOrder: {
      status: "ORDERED",
      ...(supplier !== "ALL" && { supplierId: supplier }),
      ...(type !== "ALL" && { type }),
    },
    ...(due === "LATE" && { dueDate: { lt: fromIsoDate(today) } }),
    ...(due === "TODAY" && { dueDate: { lte: fromIsoDate(today) } }),
    ...(due === "WEEK" && { dueDate: { gte: fromIsoDate(today), lte: fromIsoDate(addCalendarDays(today, 7)) } }),
    ...(q && {
      OR: [
        { purchaseOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        { purchaseOrder: { supplier: { name: { contains: q, mode: "insensitive" } } } },
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { name: { contains: q, mode: "insensitive" } },
        { specification: { contains: q, mode: "insensitive" } },
      ],
    }),
  };
}

function expectedOrder({ sort, dir }: ExpectedReceiptListParams): Prisma.PurchaseOrderLineOrderByWithRelationInput[] {
  const by = {
    dueDate: { dueDate: dir },
    number: { purchaseOrder: { number: dir } },
    supplier: { purchaseOrder: { supplier: { code: dir } } },
  }[sort];
  return [by, { dueDate: "asc" }, { purchaseOrder: { number: "asc" } }, { lineNumber: "asc" }];
}

export async function listExpectedLines(params: ExpectedReceiptListParams) {
  const where = expectedWhere(params);
  const [total, rows] = await Promise.all([
    db.purchaseOrderLine.count({ where }),
    db.purchaseOrderLine.findMany({
      where,
      include: expectedInclude,
      orderBy: expectedOrder(params),
      ...pageOf(params),
    }),
  ]);
  return { total, rows };
}

export const listExpectedLinesForExport = (params: ExpectedReceiptListParams) =>
  db.purchaseOrderLine.findMany({
    where: expectedWhere(params),
    include: expectedInclude,
    orderBy: expectedOrder(params),
  });

export type ExpectedLine = Awaited<ReturnType<typeof listExpectedLinesForExport>>[number];
