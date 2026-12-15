import "server-only";
import { type ItemPosition, STOCKED_PURCHASE, getPositions } from "@/features/inventory/positions";
import type { InventoryListParams, MovementListParams } from "@/features/inventory/schema";
import { matchesStockStatus } from "@/features/inventory/stock-queries";
import { canViewStockCost } from "@/features/items/access";
import { itemLocations } from "@/features/locations/queries";
import { NOT_ORDERED } from "@/features/replenishment/queries";
import type { Prisma } from "@/generated/prisma/client";
import { type Decimal, sum } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { matchesText } from "@/lib/search-text";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で inventory.view を確認してから使うこと。単価と金額は canViewStockCost で出し分ける */

/** 権限がなければ value は null */
export type InventoryRow = Omit<ItemPosition, "unitCost"> & { unitCost: Decimal | null; value: Decimal | null };

/** 引当や不足は計算して求めるため、絞り込みと並べ替えは取得後に行う */
export async function listInventory(
  params: Omit<InventoryListParams, "page" | "size">,
  permissions: ReadonlySet<Permission>,
): Promise<InventoryRow[]> {
  const { q, type, status, sort, dir } = params;
  const rows = (await getPositions(db, type === "ALL" ? {} : { type }))
    .filter((row) => matchesText(q, row.code, row.name))
    .filter((row) => matchesStockStatus(row, status))
    .map(({ unitCost, ...row }) => {
      const visible = canViewStockCost(permissions, row.type);
      return {
        ...row,
        unitCost: visible ? unitCost : null,
        value: visible ? row.onHand.mul(unitCost).toDecimalPlaces(0) : null,
      };
    });
  const sign = dir === "asc" ? 1 : -1;
  const compare = (a: InventoryRow, b: InventoryRow) => {
    if (sort === "code") return a.code < b.code ? -1 : 1;
    return (a[sort]?.comparedTo(b[sort] ?? 0) ?? -1) || (a.code < b.code ? -1 : 1);
  };
  return rows.toSorted((a, b) => sign * compare(a, b));
}

export const stockValueOf = (rows: InventoryRow[]) => sum(rows.flatMap((row) => row.value ?? []));

export const movementInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, type: true } },
  lot: { select: { id: true, number: true } },
  warehouse: { select: { name: true } },
  createdBy: { select: { name: true } },
  goodsReceiptLine: { select: { goodsReceipt: { select: { id: true, number: true } } } },
  purchaseReturnLine: { select: { purchaseReturn: { select: { id: true } } } },
  productionOrder: { select: { id: true, number: true } },
  inspection: { select: { id: true } },
  shipmentLine: { select: { shipment: { select: { id: true } } } },
  saleLine: { select: { sale: { select: { id: true } } } },
  stocktakeLine: { select: { stocktakeId: true } },
} satisfies Prisma.StockMovementInclude;

export type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>;

function movementWhere(params: MovementListParams): Prisma.StockMovementWhereInput {
  const { q, type, itemType, direction, warehouse, from, to } = params;
  return {
    ...(q && {
      OR: [
        { item: { code: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { lot: { number: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
        { reason: { contains: q, mode: "insensitive" } },
      ],
    }),
    ...(type !== "ALL" && { type }),
    ...(itemType !== "ALL" && { item: { type: itemType } }),
    ...(direction !== "ALL" && { quantity: direction === "IN" ? { gt: 0 } : { lt: 0 } }),
    ...(warehouse !== "ALL" && { warehouseId: warehouse }),
    movedOn: dateRange(from, to),
  };
}

const movementOrder = ({ sort, dir }: MovementListParams): Prisma.StockMovementOrderByWithRelationInput[] =>
  sort === "movedOn"
    ? [{ movedOn: dir }, { id: dir }]
    : [sort === "code" ? { item: { code: dir } } : { quantity: dir }, { movedOn: "desc" }, { id: "desc" }];

export async function listMovements(params: MovementListParams) {
  const where = movementWhere(params);
  const [total, rows] = await Promise.all([
    db.stockMovement.count({ where }),
    db.stockMovement.findMany({
      where,
      include: movementInclude,
      orderBy: movementOrder(params),
      ...pageOf(params),
    }),
  ]);
  return { total, rows };
}

export async function listMovementsForExport(params: MovementListParams) {
  return db.stockMovement.findMany({
    where: movementWhere(params),
    include: movementInclude,
    orderBy: movementOrder(params),
  });
}

export const ITEM_MOVEMENT_LIMIT = 50;

export async function getInventoryItem(itemId: string) {
  return db.item.findUnique({
    where: { id: itemId },
    include: {
      locations: itemLocations,
      material: { include: { category: { select: { name: true } } } },
      product: { include: { category: { select: { name: true } } } },
      stockBalances: { include: { warehouse: true }, orderBy: { warehouse: { code: "asc" } } },
      stockMovements: { include: movementInclude, orderBy: { id: "desc" }, take: ITEM_MOVEMENT_LIMIT },
    },
  });
}

/** 在庫を動かす、完成前の指示書 */
const OPEN_PRODUCTION = {
  linksInventory: true,
  status: { in: ["PLANNED", "RELEASED", "IN_PROGRESS", "INSPECTION"] },
} satisfies Prisma.ProductionOrderWhereInput;

/** これから入出庫する予定。日付の順 */
export async function listUpcoming(itemId: string) {
  const [purchases, requests, materials, sales, production] = await Promise.all([
    db.purchaseOrderLine.findMany({
      where: { itemId, purchaseOrder: { status: { in: ["DRAFT", "PENDING", "ORDERED"] }, ...STOCKED_PURCHASE } },
      include: { purchaseOrder: { select: { id: true, number: true, supplier: { select: { name: true } } } } },
    }),
    db.purchaseRequestLine.findMany({
      where: { itemId, purchaseRequest: { status: { in: ["DRAFT", "PENDING", "APPROVED"] } }, ...NOT_ORDERED },
      include: { purchaseRequest: { select: { id: true, number: true, purpose: true } } },
    }),
    db.productionOrderMaterial.findMany({
      where: { itemId, productionOrder: OPEN_PRODUCTION },
      include: { productionOrder: { select: { id: true, number: true, plannedStart: true, item: true } } },
    }),
    db.salesOrderLine.findMany({
      where: { itemId, salesOrder: { status: "CONFIRMED" }, OR: [{ fromStock: true }, { salesOrder: { linksInventory: true } }] },
      include: { salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } } },
    }),
    db.productionOrder.findMany({
      where: { itemId, ...OPEN_PRODUCTION },
    }),
  ]);
  return [
    ...purchases.map((line) => ({
      id: line.id,
      date: line.dueDate,
      label: "入荷予定",
      quantity: line.quantity.sub(line.receivedQuantity),
      href: `/purchase-orders/${line.purchaseOrder.id}`,
      permission: "purchaseOrders.view" as Permission,
      document: `${line.purchaseOrder.number} ${line.purchaseOrder.supplier.name}`,
    })),
    ...requests.map((line) => ({
      id: line.id,
      date: line.desiredDate,
      label: "購買を依頼中",
      quantity: line.quantity,
      href: `/purchase-requests/${line.purchaseRequest.id}`,
      permission: "purchaseRequests.view" as Permission,
      document: `${line.purchaseRequest.number} ${line.purchaseRequest.purpose}`,
    })),
    ...production.map((order) => ({
      id: order.id,
      date: order.plannedEnd,
      label: "完成予定",
      quantity: order.quantity,
      href: `/production-orders/${order.id}`,
      permission: "productionOrders.view" as Permission,
      document: order.number,
    })),
    ...materials.map((line) => ({
      id: line.id,
      date: line.productionOrder.plannedStart,
      label: "製造で使用",
      quantity: line.issuedQuantity.sub(line.requiredQuantity),
      href: `/production-orders/${line.productionOrder.id}`,
      permission: "productionOrders.view" as Permission,
      document: `${line.productionOrder.number} ${line.productionOrder.item.name}`,
    })),
    ...sales.map((line) => ({
      id: line.id,
      date: line.dueDate,
      label: "出荷予定",
      quantity: line.shippedQuantity.sub(line.quantity),
      href: `/sales-orders/${line.salesOrder.id}`,
      permission: "salesOrders.view" as Permission,
      document: `${line.salesOrder.number} ${line.salesOrder.customer.name}`,
    })),
  ]
    .filter((row) => !row.quantity.isZero() && (row.label !== "製造で使用" || row.quantity.isNegative()))
    .toSorted((a, b) => a.date.getTime() - b.date.getTime());
}

export async function listWarehouses() {
  return db.warehouse.findMany({
    orderBy: { code: "asc" },
    include: { _count: { select: { locations: true, balances: { where: { quantity: { gt: 0 } } } } } },
  });
}

export async function listActiveWarehouses() {
  return db.warehouse.findMany({ where: { isActive: true }, orderBy: { code: "asc" } });
}

export async function getWarehouse(id: string) {
  return db.warehouse.findUnique({ where: { id } });
}
