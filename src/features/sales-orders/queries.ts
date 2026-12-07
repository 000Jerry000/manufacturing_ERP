import "server-only";
import type { SalesOrderListParams } from "@/features/sales-orders/schema";
import type { Prisma } from "@/generated/prisma/client";
import { toIsoDate } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で salesOrders.view を確認してから使うこと。金額の表示には canViewSalesPrice も必要 */

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  salesRep: { select: { name: true } },
  lines: { select: { dueDate: true, quantity: true, shippedQuantity: true } },
} satisfies Prisma.SalesOrderInclude;

export const salesOrderInclude = {
  customer: { include: { salesRep: { select: { id: true, code: true, name: true, retirementDate: true } } } },
  quotation: { select: { id: true, number: true, subject: true } },
  salesRep: { select: { id: true, code: true, name: true } },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: { item: { include: { product: true } } },
  },
} satisfies Prisma.SalesOrderInclude;

export type SalesOrderRow = Prisma.SalesOrderGetPayload<{ include: typeof listInclude }>;
export type SalesOrderDetail = Prisma.SalesOrderGetPayload<{ include: typeof salesOrderInclude }>;

function whereOf({ q, status, dueFrom, dueTo }: SalesOrderListParams): Prisma.SalesOrderWhereInput {
  const dueDate = dateRange(dueFrom, dueTo);
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { customerOrderNumber: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(status !== "ALL" && { status }),
    ...(dueDate && { lines: { some: { dueDate } } }),
  };
}

const orderOf = ({ sort, dir }: SalesOrderListParams): Prisma.SalesOrderOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listSalesOrders(params: SalesOrderListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.salesOrder.count({ where }),
    db.salesOrder.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listSalesOrdersForExport(params: SalesOrderListParams) {
  return db.salesOrder.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getSalesOrder(id: string) {
  return db.salesOrder.findUnique({ where: { id }, include: salesOrderInclude });
}

type Progress = Pick<SalesOrderRow["lines"][number], "dueDate" | "quantity" | "shippedQuantity">;

/** まだ出荷していない行のうち、最も早い納期。すべて出荷済なら null */
export function nextDueDate(lines: Progress[]): Date | null {
  const open = lines.filter((line) => line.shippedQuantity.lt(line.quantity));
  return open.map((line) => line.dueDate).toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

export const isOverdue = (dueDate: Date | null, today: string) => !!dueDate && toIsoDate(dueDate) < today;

/** 出荷の進み具合(%)。単位の違う行が混ざるため、行ごとの割合を平均する */
export function shippedPercent(lines: Progress[]): number {
  if (lines.length === 0) return 0;
  const ratios = lines.map((line) => toDecimal(line.shippedQuantity).div(toDecimal(line.quantity)));
  return sum(ratios).mul(100).div(lines.length).floor().toNumber();
}
