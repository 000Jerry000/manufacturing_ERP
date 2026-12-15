import "server-only";
import { listReservations } from "@/features/inventory/order-reservations";
import { saleableOf } from "@/features/sales-orders/progress";
import type { ShipmentListParams, ShipmentStatus } from "@/features/shipments/schema";
import type { Prisma } from "@/generated/prisma/client";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で shipments.view を確認してから使うこと。金額の表示には canViewSalesPrice も必要 */

export const shipmentInclude = {
  customer: {
    select: {
      id: true,
      code: true,
      name: true,
      postalCode: true,
      address: true,
      contactDepartment: true,
      contactName: true,
      taxRounding: true,
    },
  },
  warehouse: { select: { id: true, name: true } },
  salesOrder: {
    select: {
      id: true,
      number: true,
      subject: true,
      customerOrderNumber: true,
      createdById: true,
      linksInventory: true,
      salesRep: { select: { name: true } },
    },
  },
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      salesOrderLine: { include: { item: { select: { id: true, code: true } } } },
      // 出荷したロット。取り消しの行は含めない
      stockMovements: {
        where: { reversesId: null },
        select: { quantity: true, lot: { select: { id: true, number: true } } },
        orderBy: { id: "asc" },
      },
    },
  },
  sales: { orderBy: { id: "asc" }, include: { reversedBy: { select: { id: true } } } },
} satisfies Prisma.ShipmentInclude;

export type ShipmentDetail = Prisma.ShipmentGetPayload<{ include: typeof shipmentInclude }>;

const STATUS_WHERE: Record<ShipmentStatus, Prisma.ShipmentWhereInput> = {
  SHIPPED: { cancelledAt: null, recognition: "SHIPMENT" },
  WAITING: { cancelledAt: null, recognition: "ACCEPTANCE", acceptedOn: null },
  ACCEPTED: { cancelledAt: null, acceptedOn: { not: null } },
  CANCELLED: { cancelledAt: { not: null } },
};

function whereOf({ q, status, from, to }: ShipmentListParams): Prisma.ShipmentWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { trackingNumber: { contains: halfWidth, mode: "insensitive" } },
        { salesOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
        { lines: { some: { salesOrderLine: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    }),
    ...(status !== "ALL" && STATUS_WHERE[status]),
    shippedOn: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: ShipmentListParams): Prisma.ShipmentOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listShipments(params: ShipmentListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.shipment.count({ where }),
    db.shipment.findMany({ where, include: shipmentInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 出力は明細ごとの行にする */
export async function listShipmentLinesForExport(params: ShipmentListParams) {
  const shipments = await db.shipment.findMany({
    where: whereOf(params),
    include: shipmentInclude,
    orderBy: orderOf(params),
  });
  return shipments.flatMap((shipment) => shipment.lines.map((line) => ({ shipment, line })));
}

export type ShipmentLineRow = Awaited<ReturnType<typeof listShipmentLinesForExport>>[number];

export async function getShipment(id: string) {
  return db.shipment.findUnique({ where: { id }, include: shipmentInclude });
}

/** 検収基準の得意先に出荷し、検収の連絡を待っているもの。出荷の古い順 */
export async function listWaitingAcceptance() {
  return db.shipment.findMany({
    where: STATUS_WHERE.WAITING,
    include: shipmentInclude,
    orderBy: [{ shippedOn: "asc" }, { number: "asc" }],
  });
}

const openLineInclude = {
  item: { select: { id: true, code: true, stock: { select: { quantity: true } } } },
  salesOrder: {
    select: {
      id: true,
      number: true,
      linksInventory: true,
      customer: { select: { name: true, salesRecognition: true } },
    },
  },
  productionOrders: {
    where: { status: { not: "CANCELLED" } },
    orderBy: { number: "asc" },
    select: { id: true, number: true, status: true, completedQuantity: true },
  },
} satisfies Prisma.SalesOrderLineInclude;

/** 確定した受注のうち、出荷が残っている明細。納期の早い順。ほかの受注のために製造した分は、出荷できる在庫に数えない */
export async function listShippableLines() {
  const lines = await db.salesOrderLine.findMany({
    where: {
      salesOrder: { status: "CONFIRMED" },
      shippedQuantity: { lt: db.salesOrderLine.fields.quantity },
    },
    include: openLineInclude,
    orderBy: [{ dueDate: "asc" }, { salesOrder: { number: "asc" } }, { lineNumber: "asc" }],
  });
  const reservations = await listReservations(db, [...new Set(lines.map((line) => line.itemId))]);
  return lines.map((line) => {
    const remaining = line.quantity.sub(line.shippedQuantity);
    // 在庫と連動しない受注では、在庫の代わりに、完成した数で判断する
    if (!line.salesOrder.linksInventory && !line.fromStock) {
      const available = saleableOf(line);
      return { ...line, remaining, reserved: toDecimal(0), available, isReady: available.gte(toDecimal(remaining)) };
    }
    const onHand = toDecimal(line.item.stock?.quantity ?? 0);
    const others = reservations.filter((row) => row.itemId === line.itemId && row.id !== line.salesOrder.id);
    const reserved = Decimal.min(sum(others.map((row) => row.quantity)), onHand);
    const available = onHand.sub(reserved);
    return { ...line, remaining, reserved, available, isReady: available.gte(toDecimal(remaining)) };
  });
}
