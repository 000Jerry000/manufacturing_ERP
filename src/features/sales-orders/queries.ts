import "server-only";
import type { SalesOrderListParams } from "@/features/sales-orders/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で salesOrders.view を確認してから使うこと。金額の表示には canViewSalesPrice も必要 */

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  salesRep: { select: { name: true } },
  lines: {
    select: {
      dueDate: true,
      quantity: true,
      shippedQuantity: true,
      unitPrice: true,
      discountRate: true,
      fromStock: true,
      productionOrders: { where: { status: { not: "CANCELLED" } }, select: { completedQuantity: true } },
    },
  },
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
    include: {
      item: { include: { product: true } },
      productionOrders: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { number: "asc" },
        select: {
          id: true,
          number: true,
          status: true,
          quantity: true,
          completedQuantity: true,
          operations: { select: { status: true } },
        },
      },
    },
  },
  shipments: {
    orderBy: { number: "asc" },
    include: { lines: { orderBy: { lineNumber: "asc" }, include: { salesOrderLine: true } } },
  },
} satisfies Prisma.SalesOrderInclude;

export type SalesOrderRow = Prisma.SalesOrderGetPayload<{ include: typeof listInclude }>;
export type SalesOrderDetail = Prisma.SalesOrderGetPayload<{ include: typeof salesOrderInclude }>;

/** 確定した受注のうち、納期を過ぎても出荷が残っているもの */
export const lateSalesOrders = (today = businessToday()): Prisma.SalesOrderWhereInput => ({
  status: "CONFIRMED",
  lines: {
    some: { dueDate: { lt: fromIsoDate(today) }, shippedQuantity: { lt: db.salesOrderLine.fields.quantity } },
  },
});

function whereOf({ q, status, dueFrom, dueTo }: SalesOrderListParams): Prisma.SalesOrderWhereInput {
  const dueDate = dateRange(dueFrom, dueTo);
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { customerOrderNumber: { contains: halfWidth, mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
      ],
    }),
    AND: status === "LATE" ? lateSalesOrders() : status === "ALL" ? {} : { status },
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
