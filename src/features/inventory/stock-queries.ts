import "server-only";
import { type ItemPosition, getPositions } from "@/features/inventory/positions";
import { reserveLots } from "@/features/inventory/reservations";
import type { MaterialStockListParams, ProductStockListParams } from "@/features/inventory/schema";
import { splitValue, valueOf } from "@/features/inventory/value";
import { canViewStockCost } from "@/features/items/access";
import { itemLocations, locationCodeOf } from "@/features/locations/queries";
import { materialSpecification } from "@/features/lookup/options";
import type { Prisma } from "@/generated/prisma/client";
import { toIsoDate } from "@/lib/format";
import { Decimal, toDecimal } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { matchesText } from "@/lib/search-text";
import { db } from "@/server/db";

/** 呼び出し側で inventory.view を確認してから使うこと。単価と金額は、権限がなければ null にする */

type Permissions = ReadonlySet<Permission>;

export const matchesStockStatus = (
  row: ItemPosition,
  status: "ALL" | "STOCKED" | "EMPTY" | "REORDER" | "SHORT",
): boolean => {
  if (status === "STOCKED") return row.onHand.gt(0);
  if (status === "EMPTY") return row.onHand.isZero();
  if (status === "REORDER") return row.type === "MATERIAL" ? row.needsReorder : row.shortage.gt(0);
  return status !== "SHORT" || row.shortage.gt(0);
};

/** 計算して求める値で並べ替える。値が同じときは、コードの順にする */
const byValue = <Row>(value: (row: Row) => Decimal | string | null, code: (row: Row) => string, dir: "asc" | "desc") => {
  const sign = dir === "asc" ? 1 : -1;
  return (a: Row, b: Row) => {
    const [x, y] = [value(a), value(b)];
    const compared =
      typeof x === "string" || typeof y === "string"
        ? String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0
        : (x ?? new Decimal(0)).comparedTo(y ?? new Decimal(0));
    return compared * sign || (code(a) < code(b) ? -1 : 1);
  };
};

// ---- 材料 ----

export async function listMaterialStock(
  params: Omit<MaterialStockListParams, "page" | "size">,
  permissions: Permissions,
) {
  const showCost = canViewStockCost(permissions, "MATERIAL");
  const positions = await getPositions(db, { type: "MATERIAL" });
  const materials = await db.material.findMany({
    where: { itemId: { in: positions.map((row) => row.itemId) } },
    include: {
      category: { select: { code: true, name: true } },
      item: {
        select: {
          locations: itemLocations,
          stockBalances: { include: { warehouse: { select: { name: true } } }, orderBy: { warehouse: { code: "asc" } } },
        },
      },
    },
  });
  const materialOf = new Map(materials.map((row) => [row.itemId, row]));
  const { sort, dir } = params;
  return positions
    .map((position) => {
      const { category, item, ...material } = materialOf.get(position.itemId)!;
      return {
        position,
        category,
        specification: materialSpecification(material),
        places: item.stockBalances
          .filter((row) => row.quantity.gt(0))
          .map((row) => ({
            warehouseId: row.warehouseId,
            warehouse: row.warehouse.name,
            location: locationCodeOf(item, row.warehouseId),
            quantity: row.quantity,
          })),
        unitCost: showCost ? position.unitCost : null,
        value: showCost ? valueOf(position.onHand, position.unitCost) : null,
      };
    })
    .filter((row) =>
      matchesText(
        params.q,
        row.position.code,
        row.position.name,
        row.specification,
        ...row.places.map((place) => place.location),
      ),
    )
    .filter((row) => params.category === "ALL" || row.category.code === params.category)
    .filter((row) => params.warehouse === "ALL" || row.places.some((place) => place.warehouseId === params.warehouse))
    .filter((row) => matchesStockStatus(row.position, params.status))
    .toSorted(
      byValue(
        ({ position, ...row }) =>
          sort === "onHand" || sort === "available" || sort === "code" ? position[sort] : row[sort],
        (row) => row.position.code,
        dir,
      ),
    );
}

export type MaterialStockRow = Awaited<ReturnType<typeof listMaterialStock>>[number];

// ---- 製品(ロットごと) ----

const lotInclude = {
  item: {
    select: {
      id: true,
      code: true,
      name: true,
      unit: true,
      locations: itemLocations,
      product: { select: { drawingNumber: true, category: { select: { code: true, name: true } } } },
    },
  },
  productionOrder: {
    select: {
      id: true,
      number: true,
      salesOrderLine: {
        select: {
          id: true,
          quantity: true,
          shippedQuantity: true,
          salesOrder: { select: { id: true, number: true, status: true, customer: { select: { name: true } } } },
        },
      },
    },
  },
} satisfies Prisma.LotInclude;

/** 在庫のあるロットを、倉庫ごとの行にする。引当は品目ごとに計算し、ロットに割り振る */
export async function listLotStock(tx: Prisma.TransactionClient, permissions: Permissions, itemId?: string) {
  const showCost = canViewStockCost(permissions, "PRODUCT");
  const balances = await tx.lotBalance.findMany({
    where: { quantity: { gt: 0 }, ...(itemId && { lot: { itemId } }) },
    include: { lot: { include: lotInclude }, warehouse: { select: { id: true, name: true } } },
    orderBy: [{ lot: { producedOn: "asc" } }, { lot: { number: "asc" } }, { warehouse: { code: "asc" } }],
  });
  const positions = await getPositions(tx, { itemIds: [...new Set(balances.map((row) => row.lot.itemId))] });
  return positions.flatMap((position) => {
    const rows = balances.filter((row) => row.lot.itemId === position.itemId);
    const reserved = reserveLots(
      rows.map(({ quantity, lot: { productionOrder } }) => {
        const line = productionOrder?.salesOrderLine;
        return {
          quantity,
          madeFor:
            line?.salesOrder.status === "CONFIRMED"
              ? { lineId: line.id, remaining: line.quantity.sub(line.shippedQuantity) }
              : null,
        };
      }),
      position.allocated,
    );
    const values = splitValue(rows, position.unitCost);
    return rows.map(({ lot, warehouse, ...row }, index) => {
      const quantity = toDecimal(row.quantity);
      return {
        lot,
        item: lot.item,
        category: lot.item.product!.category,
        warehouse,
        location: locationCodeOf(lot.item, warehouse.id),
        quantity,
        reserved: reserved[index]!,
        available: quantity.sub(reserved[index]!),
        unitCost: showCost ? position.unitCost : null,
        value: showCost ? values[index]! : null,
      };
    });
  });
}

export type LotStockRow = Awaited<ReturnType<typeof listLotStock>>[number];

export async function listProductStock(
  params: Omit<ProductStockListParams, "page" | "size">,
  permissions: Permissions,
): Promise<LotStockRow[]> {
  const { q, category, warehouse, reserved, from, to, sort, dir } = params;
  const producedOn = (row: LotStockRow) => toIsoDate(row.lot.producedOn);
  return (await listLotStock(db, permissions))
    .filter((row) =>
      matchesText(
        q,
        row.item.code,
        row.item.name,
        row.lot.number,
        row.location,
        row.lot.productionOrder?.number,
        row.lot.productionOrder?.salesOrderLine?.salesOrder.number,
      ),
    )
    .filter((row) => category === "ALL" || row.category.code === category)
    .filter((row) => warehouse === "ALL" || row.warehouse.id === warehouse)
    .filter((row) => reserved === "ALL" || (reserved === "FREE" ? row.available.gt(0) : row.reserved.gt(0)))
    .filter((row) => (!from || producedOn(row) >= from) && (!to || producedOn(row) <= to))
    .toSorted(
      byValue(
        (row) =>
          sort === "code"
            ? row.item.code
            : sort === "lot"
              ? row.lot.number
              : sort === "producedOn"
                ? producedOn(row)
                : row[sort],
        (row) => `${row.item.code} ${row.lot.number} ${row.warehouse.name}`,
        dir,
      ),
    );
}
