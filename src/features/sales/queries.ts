import "server-only";
import type { SaleListParams, SaleStatus } from "@/features/sales/schema";
import type { Prisma } from "@/generated/prisma/client";
import { sum } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で sales.view を確認してから使うこと。原価と粗利の表示には costs.view も必要 */

const activeInvoice = {
  where: { isActive: true },
  select: { invoice: { select: { id: true, number: true } } },
} as const;

export const saleInclude = {
  customer: { select: { id: true, code: true, name: true } },
  salesOrder: { select: { id: true, number: true, subject: true, salesRep: { select: { name: true } } } },
  shipment: { select: { id: true, number: true, version: true, recognition: true } },
  original: { select: { id: true, number: true } },
  reverses: { select: { id: true, number: true } },
  reversedBy: { select: { id: true, number: true } },
  adjustments: {
    orderBy: { id: "asc" },
    include: { lines: true, reversedBy: { select: { id: true } } },
  },
  createdBy: { select: { name: true } },
  invoices: activeInvoice,
  lines: { orderBy: { lineNumber: "asc" }, include: { item: { select: { id: true, code: true } } } },
} satisfies Prisma.SaleInclude;

export type SaleDetail = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

/** 請求の対象になる売上。取り消した売上と、その赤伝は除く */
export const UNBILLED_SALE = {
  reversesId: null,
  reversedBy: null,
  invoices: { none: { isActive: true } },
} satisfies Prisma.SaleWhereInput;

const orderSaleInclude = {
  shipment: { select: { id: true, number: true } },
  reversedBy: { select: { id: true } },
  invoices: {
    where: { isActive: true },
    include: {
      invoice: {
        select: {
          id: true,
          number: true,
          dueDate: true,
          totalAmount: true,
          paidAmount: true,
          cancelledAt: true,
          allocations: {
            where: { payment: { cancelledAt: null } },
            orderBy: { id: "asc" },
            select: { payment: { select: { id: true, number: true } } },
          },
        },
      },
    },
  },
} satisfies Prisma.SaleInclude;

/** 受注から計上した売上と、その請求、入金。取り消した売上と赤伝も含む */
export const listSalesOfOrder = (salesOrderId: string) =>
  db.sale.findMany({ where: { salesOrderId }, include: orderSaleInclude, orderBy: { number: "asc" } });

const STATUS_WHERE: Record<SaleStatus, Prisma.SaleWhereInput> = {
  UNBILLED: UNBILLED_SALE,
  BILLED: { invoices: { some: { isActive: true } } },
  REVERSED: { OR: [{ reversesId: { not: null } }, { reversedBy: { isNot: null } }] },
};

export const saleStatusOf = (row: Pick<SaleDetail, "reversesId" | "reversedBy" | "invoices">): SaleStatus =>
  row.reversesId || row.reversedBy ? "REVERSED" : row.invoices.length > 0 ? "BILLED" : "UNBILLED";

function whereOf({ q, type, status, from, to }: SaleListParams): Prisma.SaleWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    AND: [
      q
        ? {
            OR: [
              { number: { contains: halfWidth, mode: "insensitive" } },
              { salesOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
              { shipment: { number: { contains: halfWidth, mode: "insensitive" } } },
              { customer: { name: { contains: q, mode: "insensitive" } } },
              { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
              { lines: { some: { name: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {},
      status === "ALL" ? {} : STATUS_WHERE[status],
    ],
    ...(type !== "ALL" && { type }),
    salesDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: SaleListParams): Prisma.SaleOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: dir },
];

export async function listSales(params: SaleListParams) {
  const where = whereOf(params);
  const [totals, rows] = await Promise.all([
    db.sale.aggregate({ where, _count: true, _sum: { amount: true, cost: true } }),
    db.sale.findMany({ where, include: saleInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return {
    total: totals._count,
    amount: sum([totals._sum.amount ?? 0]),
    cost: sum([totals._sum.cost ?? 0]),
    rows,
  };
}

/** 出力は明細ごとの行にする */
export async function listSaleLinesForExport(params: SaleListParams) {
  const sales = await db.sale.findMany({ where: whereOf(params), include: saleInclude, orderBy: orderOf(params) });
  return sales.flatMap((sale) => sale.lines.map((line) => ({ sale, line })));
}

export type SaleLineRow = Awaited<ReturnType<typeof listSaleLinesForExport>>[number];

export async function getSale(id: string) {
  return db.sale.findUnique({ where: { id }, include: saleInclude });
}
