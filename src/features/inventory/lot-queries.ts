import "server-only";
import { movementInclude } from "@/features/inventory/queries";
import type { Prisma } from "@/generated/prisma/client";
import { Decimal, sum } from "@/lib/money";
import { db } from "@/server/db";

/** 呼び出し側で inventory.view を確認してから使うこと */

const lotInclude = {
  item: { include: { product: { include: { category: { select: { name: true } } } } } },
  productionOrder: {
    include: {
      department: { select: { name: true } },
      salesOrderLine: {
        select: { salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } } },
      },
      inspections: { where: { status: "APPROVED" }, orderBy: { id: "asc" }, select: { id: true, number: true, type: true } },
    },
  },
  balances: {
    where: { quantity: { gt: 0 } },
    include: { warehouse: { select: { id: true, name: true } } },
    orderBy: { warehouse: { code: "asc" } },
  },
  movements: { include: movementInclude, orderBy: { id: "asc" } },
} satisfies Prisma.LotInclude;

export async function getLot(id: string) {
  return db.lot.findUnique({ where: { id }, include: lotInclude });
}

export type LotDetail = NonNullable<Awaited<ReturnType<typeof getLot>>>;

/** 製造で出し入れした数を相殺して、実際に使った数にする */
const netUsage = (rows: { quantity: { toString(): string } }[]): Decimal => sum(rows.map((row) => row.quantity)).neg();

/** このロットの製造に使った材料と半製品。半製品は、使ったロットごとに分ける */
export async function listLotSources(productionOrderId: string) {
  const rows = await db.stockMovement.findMany({
    where: { productionOrderId, type: { in: ["ISSUE", "RETURN"] } },
    include: {
      item: { select: { id: true, code: true, name: true, unit: true, type: true } },
      lot: { select: { id: true, number: true, producedOn: true } },
    },
    orderBy: [{ item: { type: "asc" } }, { item: { code: "asc" } }, { id: "asc" }],
  });
  return [...Map.groupBy(rows, (row) => `${row.itemId}:${row.lotId}`)]
    .map(([key, group]) => ({ key, item: group[0]!.item, lot: group[0]!.lot, quantity: netUsage(group) }))
    .filter((row) => row.quantity.gt(0));
}

/** このロットを使って製造したもの */
export async function listLotUses(lotId: string) {
  const rows = await db.stockMovement.findMany({
    where: { lotId, type: { in: ["ISSUE", "RETURN"] }, productionOrderId: { not: null } },
    include: {
      productionOrder: {
        select: {
          id: true,
          number: true,
          item: { select: { code: true, name: true } },
          lot: { select: { id: true, number: true } },
        },
      },
    },
    orderBy: { id: "asc" },
  });
  return [...Map.groupBy(rows, (row) => row.productionOrderId!)]
    .map(([id, group]) => ({ id, order: group[0]!.productionOrder!, quantity: netUsage(group) }))
    .filter((row) => row.quantity.gt(0));
}

/** このロットの出荷先。得意先から戻った分は、別の行にする */
export async function listLotShipments(lotId: string) {
  const rows = await db.stockMovement.findMany({
    where: { lotId, type: { in: ["SHIPMENT", "SALES_RETURN"] }, reversesId: null, reversedBy: null },
    include: {
      shipmentLine: {
        select: {
          shipment: { select: { id: true, number: true, shippedOn: true, customer: { select: { name: true } } } },
        },
      },
      saleLine: {
        select: { sale: { select: { id: true, number: true, customer: { select: { name: true } } } } },
      },
    },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    date: row.movedOn,
    quantity: row.quantity.neg(),
    shipment: row.shipmentLine?.shipment ?? null,
    sale: row.saleLine?.sale ?? null,
    customer: (row.shipmentLine?.shipment ?? row.saleLine?.sale)?.customer.name ?? "",
  }));
}
