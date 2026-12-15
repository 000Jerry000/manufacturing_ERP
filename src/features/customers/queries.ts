import "server-only";
import type { CustomerListParams } from "@/features/customers/schema";
import { type MonthRange, rangeOf } from "@/features/reports/period";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { codeNameKanaFilter } from "@/lib/search-text";
import { monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/** 呼び出し側で customers.view を確認してから使うこと */

export const customerInclude = {
  salesRep: { select: { id: true, code: true, name: true } },
} satisfies Prisma.CustomerInclude;

export type CustomerRow = Prisma.CustomerGetPayload<{ include: typeof customerInclude }>;

function whereOf({ q, status }: CustomerListParams): Prisma.CustomerWhereInput {
  return {
    ...(q && {
      OR: [...codeNameKanaFilter(q), { contactName: { contains: q } }, { phone: { contains: q } }],
    }),
    ...(status !== "all" && { isActive: status === "active" }),
  };
}

const orderOf = ({ sort, dir }: CustomerListParams): Prisma.CustomerOrderByWithRelationInput[] => [
  { [sort]: dir },
  { id: "asc" },
];

export async function listCustomers(params: CustomerListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.customer.count({ where }),
    db.customer.findMany({
      where,
      include: customerInclude,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listCustomersForExport(params: CustomerListParams) {
  return db.customer.findMany({
    where: whereOf(params),
    include: customerInclude,
    orderBy: orderOf(params),
  });
}

export async function getCustomer(id: string) {
  return db.customer.findUnique({ where: { id }, include: customerInclude });
}

export async function listCustomerProducts(customerId: string) {
  return db.product.findMany({
    where: { customerId },
    orderBy: { item: { code: "asc" } },
    select: {
      itemId: true,
      drawingNumber: true,
      item: { select: { code: true, name: true, isActive: true } },
    },
  });
}

const RECENT = 5;

const recentSelect = { id: true, number: true, subject: true, status: true } as const;

export async function listRecentQuotations(customerId: string) {
  return db.quotation.findMany({
    where: { customerId },
    orderBy: [{ issueDate: "desc" }, { number: "desc" }],
    take: RECENT,
    select: { ...recentSelect, validUntil: true },
  });
}

export async function listRecentSalesOrders(customerId: string) {
  return db.salesOrder.findMany({
    where: { customerId },
    orderBy: [{ orderDate: "desc" }, { number: "desc" }],
    take: RECENT,
    select: { ...recentSelect, linksInventory: true },
  });
}

export async function listRecentInvoices(customerId: string) {
  return db.invoice.findMany({ where: { customerId }, orderBy: { number: "desc" }, take: RECENT });
}

export async function listRecentPayments(customerId: string) {
  return db.payment.findMany({
    where: { customerId },
    orderBy: [{ receivedOn: "desc" }, { number: "desc" }],
    take: RECENT,
    select: { id: true, number: true, receivedOn: true, method: true, amount: true, cancelledAt: true },
  });
}

/** この得意先への、今月・今期・前期の売上高(税抜) */
export async function getCustomerSales(customerId: string, fiscalYearStartMonth: number, today = businessToday()) {
  const month = today.slice(0, 7);
  const amountOf = async (range: MonthRange) => {
    const { _sum } = await db.sale.aggregate({
      where: {
        customerId,
        salesDate: { gte: fromIsoDate(monthRange(range.from).from), lte: fromIsoDate(monthRange(range.to).to) },
      },
      _sum: { amount: true },
    });
    return { range, amount: toDecimal(_sum.amount ?? 0) };
  };
  const [thisMonth, thisYear, lastYear] = await Promise.all([
    amountOf({ from: month, to: month }),
    amountOf(rangeOf({ period: "THIS_YEAR" }, fiscalYearStartMonth, today)),
    amountOf(rangeOf({ period: "LAST_YEAR" }, fiscalYearStartMonth, today)),
  ]);
  return { thisMonth, thisYear, lastYear };
}
