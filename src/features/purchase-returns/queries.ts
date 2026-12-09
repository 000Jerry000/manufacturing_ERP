import "server-only";
import type { PurchaseReturnListParams } from "@/features/purchase-returns/schema";
import type { Prisma } from "@/generated/prisma/client";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で goodsReceipts.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要 */

export const purchaseReturnInclude = {
  supplier: { select: { id: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  inspection: { select: { id: true, number: true } },
  goodsReceipt: {
    select: { id: true, number: true, purchaseOrder: { select: { id: true, number: true } } },
  },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      goodsReceiptLine: {
        include: { purchaseOrderLine: { include: { item: { select: { id: true, code: true } } } } },
      },
    },
  },
} satisfies Prisma.PurchaseReturnInclude;

export type PurchaseReturnDetail = Prisma.PurchaseReturnGetPayload<{ include: typeof purchaseReturnInclude }>;

function whereOf(params: PurchaseReturnListParams): Prisma.PurchaseReturnWhereInput {
  const { q, supplier, handling, status, from, to } = params;
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { goodsReceipt: { number: { contains: halfWidth, mode: "insensitive" } } },
        { goodsReceipt: { purchaseOrder: { number: { contains: halfWidth, mode: "insensitive" } } } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
        { reason: { contains: q, mode: "insensitive" } },
        {
          lines: {
            some: { goodsReceiptLine: { purchaseOrderLine: { name: { contains: q, mode: "insensitive" } } } },
          },
        },
      ],
    }),
    ...(supplier !== "ALL" && { supplierId: supplier }),
    ...(handling !== "ALL" && { isReplacement: handling === "REPLACE" }),
    ...(status !== "ALL" && { cancelledAt: status === "CANCELLED" ? { not: null } : null }),
    returnDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: PurchaseReturnListParams): Prisma.PurchaseReturnOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listPurchaseReturns(params: PurchaseReturnListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.purchaseReturn.count({ where }),
    db.purchaseReturn.findMany({ where, include: purchaseReturnInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 出力は明細ごとの行にする */
export async function listPurchaseReturnLinesForExport(params: PurchaseReturnListParams) {
  const rows = await db.purchaseReturn.findMany({
    where: whereOf(params),
    include: purchaseReturnInclude,
    orderBy: orderOf(params),
  });
  return rows.flatMap((document) => document.lines.map((line) => ({ document, line })));
}

export type PurchaseReturnLineRow = Awaited<ReturnType<typeof listPurchaseReturnLinesForExport>>[number];

export async function getPurchaseReturn(id: string) {
  return db.purchaseReturn.findUnique({ where: { id }, include: purchaseReturnInclude });
}

/** 入荷の明細ごとに、返品できる数を求めるための関連 */
export const returnableInclude = {
  returnLines: { where: { purchaseReturn: { cancelledAt: null } }, select: { quantity: true } },
  inspections: {
    where: { status: { not: "CANCELLED" } },
    select: { status: true, rejectedQuantity: true, disposition: true },
  },
} satisfies Prisma.GoodsReceiptLineInclude;

type Quantity = { toString(): string };

export const returnedQuantityOf = (line: { returnLines: { quantity: Quantity }[] }): Decimal =>
  sum(line.returnLines.map((row) => row.quantity));

/** 受入検査で不合格にし、まだ返品の記録になっていない数。承認前の検査や、廃棄にした分 */
const heldByInspection = (row: { status: string; rejectedQuantity: Quantity; disposition: string | null }) =>
  row.status === "APPROVED" && row.disposition?.startsWith("RETURN") ? 0 : row.rejectedQuantity;

/** 返品できる数。受入検査で不合格にした分は、検査の承認で在庫から除くため(承認前でも)含めない */
export const returnableQuantityOf = (line: {
  acceptedQuantity: Quantity;
  returnLines: { quantity: Quantity }[];
  inspections: { status: string; rejectedQuantity: Quantity; disposition: string | null }[];
}): Decimal =>
  toDecimal(line.acceptedQuantity)
    .sub(returnedQuantityOf(line))
    .sub(sum(line.inspections.map(heldByInspection)));
