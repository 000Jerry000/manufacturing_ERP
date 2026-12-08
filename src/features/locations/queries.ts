import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

/** 呼び出し側で inventory.view を確認してから使うこと */

/** 品目の置き場。倉庫ごとに 1 か所 */
export const itemLocations = {
  select: { warehouseId: true, location: { select: { id: true, code: true } } },
} satisfies Prisma.Item$locationsArgs;

type WithLocations = { locations: { warehouseId: string; location: { code: string } }[] };

/** その倉庫での棚番。決まっていなければ空文字 */
export const locationCodeOf = (item: WithLocations, warehouseId: string): string =>
  item.locations.find((row) => row.warehouseId === warehouseId)?.location.code ?? "";

const locationInclude = {
  items: {
    select: { item: { select: { id: true, code: true, name: true, type: true, unit: true, stockBalances: true } } },
    orderBy: { item: { code: "asc" } },
  },
} satisfies Prisma.StorageLocationInclude;

export async function listLocations(warehouseId: string) {
  return db.storageLocation.findMany({
    where: { warehouseId },
    include: locationInclude,
    orderBy: { code: "asc" },
  });
}

export type LocationRow = Awaited<ReturnType<typeof listLocations>>[number];

/** 出力は、棚番と品目の組み合わせごとの行にする。品目のない棚番も 1 行にする */
export async function listLocationItemsForExport(warehouseId: string) {
  const rows = await listLocations(warehouseId);
  return rows.flatMap((location) =>
    (location.items.length > 0 ? location.items : [null]).map((row) => ({
      location,
      item: row?.item ?? null,
      quantity: row?.item.stockBalances.find((balance) => balance.warehouseId === warehouseId)?.quantity ?? null,
    })),
  );
}

export type LocationItemRow = Awaited<ReturnType<typeof listLocationItemsForExport>>[number];

/** 倉庫ごとの、選べる棚番 */
export async function listLocationOptions() {
  const rows = await db.storageLocation.findMany({ where: { isActive: true }, orderBy: { code: "asc" } });
  return Map.groupBy(rows, (row) => row.warehouseId);
}
