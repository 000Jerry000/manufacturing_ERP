import "server-only";
import type { GoodsReceiptListParams } from "@/features/goods-receipts/schema";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で goodsReceipts.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要 */

export const goodsReceiptInclude = {
  supplier: { select: { id: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  purchaseOrder: { select: { id: true, number: true, type: true } },
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      purchaseOrderLine: {
        include: {
          item: { select: { id: true, code: true } },
          operation: { select: { id: true, productionOrder: { select: { id: true, number: true } } } },
        },
      },
    },
  },
} satisfies Prisma.GoodsReceiptInclude;

export type GoodsReceiptDetail = Prisma.GoodsReceiptGetPayload<{ include: typeof goodsReceiptInclude }>;

function whereOf({ q, status, from, to }: GoodsReceiptListParams): Prisma.GoodsReceiptWhereInput {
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
    ...(status !== "ALL" && { cancelledAt: status === "CANCELLED" ? { not: null } : null }),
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

/** 発注済で、まだ届いていない明細。納期の早い順 */
export async function listExpectedLines() {
  const lines = await db.purchaseOrderLine.findMany({
    where: { purchaseOrder: { status: "ORDERED" } },
    include: {
      purchaseOrder: { select: { id: true, number: true, type: true, supplier: { select: { name: true } } } },
    },
    orderBy: [{ dueDate: "asc" }, { purchaseOrder: { number: "asc" } }, { lineNumber: "asc" }],
  });
  return lines.filter((line) => line.receivedQuantity.lt(line.quantity));
}
