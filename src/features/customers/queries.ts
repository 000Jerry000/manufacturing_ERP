import "server-only";
import type { CustomerListParams } from "@/features/customers/schema";
import type { Prisma } from "@/generated/prisma/client";
import { codeNameKanaFilter } from "@/lib/search-text";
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
    select: recentSelect,
  });
}

export async function listRecentSalesOrders(customerId: string) {
  return db.salesOrder.findMany({
    where: { customerId },
    orderBy: [{ orderDate: "desc" }, { number: "desc" }],
    take: RECENT,
    select: recentSelect,
  });
}

export async function listRecentInvoices(customerId: string) {
  return db.invoice.findMany({ where: { customerId }, orderBy: { number: "desc" }, take: RECENT });
}
