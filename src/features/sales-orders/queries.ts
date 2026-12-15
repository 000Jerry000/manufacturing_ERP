import "server-only";
import { unplannedQuantity } from "@/features/production/queries";
import { saleableOf } from "@/features/sales-orders/progress";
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
      quotationLine: { select: { processes: { select: { isOutsourced: true } } } },
      productionOrders: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { number: "asc" },
        select: {
          id: true,
          number: true,
          status: true,
          quantity: true,
          completedQuantity: true,
          operations: { select: { status: true, isOutsourced: true, defectQuantity: true } },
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

/** 指示書を待っている受注と、完成して売上にできる受注。売上を出荷から計上する受注は、売上待ちに含めない */
export async function waitingSalesOrders(): Promise<{ uninstructed: string[]; saleable: string[] }> {
  const orders = await db.salesOrder.findMany({
    where: { status: "CONFIRMED" },
    select: {
      id: true,
      linksInventory: true,
      lines: {
        select: {
          quantity: true,
          shippedQuantity: true,
          fromStock: true,
          productionOrders: {
            where: { status: { not: "CANCELLED" } },
            select: {
              status: true,
              quantity: true,
              completedQuantity: true,
              operations: { select: { defectQuantity: true } },
            },
          },
        },
      },
    },
  });
  const idsOf = (matches: (order: (typeof orders)[number]) => boolean) => orders.filter(matches).map((order) => order.id);
  return {
    uninstructed: idsOf((order) => order.lines.some((line) => unplannedQuantity(line).gt(0))),
    saleable: idsOf((order) => !order.linksInventory && order.lines.some((line) => saleableOf(line).gt(0))),
  };
}

async function statusWhere(status: SalesOrderListParams["status"]): Promise<Prisma.SalesOrderWhereInput> {
  if (status === "ALL") return {};
  if (status === "LATE") return lateSalesOrders();
  if (status === "UNINSTRUCTED") return { id: { in: (await waitingSalesOrders()).uninstructed } };
  if (status === "SALEABLE") return { id: { in: (await waitingSalesOrders()).saleable } };
  return { status };
}

async function whereOf({ q, status, dueFrom, dueTo }: SalesOrderListParams): Promise<Prisma.SalesOrderWhereInput> {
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
    AND: await statusWhere(status),
    ...(dueDate && { lines: { some: { dueDate } } }),
  };
}

const orderOf = ({ sort, dir }: SalesOrderListParams): Prisma.SalesOrderOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listSalesOrders(params: SalesOrderListParams) {
  const where = await whereOf(params);
  const [total, rows] = await Promise.all([
    db.salesOrder.count({ where }),
    db.salesOrder.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listSalesOrdersForExport(params: SalesOrderListParams) {
  return db.salesOrder.findMany({ where: await whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getSalesOrder(id: string) {
  return db.salesOrder.findUnique({ where: { id }, include: salesOrderInclude });
}
