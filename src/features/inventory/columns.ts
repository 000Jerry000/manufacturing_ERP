import type { InventoryRow, MovementRow } from "@/features/inventory/queries";
import { DEFAULT_ITEM_TYPE_LABELS, MOVEMENT_TYPE_LABELS } from "@/features/inventory/schema";
import type { LotStockRow, MaterialStockRow } from "@/features/inventory/stock-queries";
import { canViewStockCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import type { Permission } from "@/lib/permissions";

type Permissions = ReadonlySet<Permission>;

const canViewAnyCost = (permissions: Permissions) =>
  canViewStockCost(permissions, "MATERIAL") || canViewStockCost(permissions, "PRODUCT");

export const inventoryColumns = (permissions: Permissions): readonly Column<InventoryRow>[] => [
  ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
  ["コード", (row) => row.code],
  ["品名", (row) => row.name],
  ["単位", (row) => row.unit],
  ["手持ち", (row) => row.onHand.toString(), "number"],
  ["引当", (row) => row.allocated.toString(), "number"],
  ["使える在庫", (row) => row.available.toString(), "number"],
  ["計画中の所要", (row) => row.planned.toString(), "number"],
  ["発注残", (row) => row.onOrder.toString(), "number"],
  ["依頼中", (row) => row.requested.toString(), "number"],
  ["製造中", (row) => row.inProduction.toString(), "number"],
  ["安全在庫", (row) => row.safetyStock.toString(), "number"],
  ["発注点", (row) => (row.type === "MATERIAL" ? row.reorderPoint.toString() : ""), "number"],
  ["不足", (row) => row.shortage.toString(), "number"],
  ...(canViewAnyCost(permissions)
    ? ([
        ["評価単価", (row) => row.unitCost?.toString() ?? "", "number"],
        ["在庫金額", (row) => row.value?.toString() ?? "", "number"],
      ] as const satisfies readonly Column<InventoryRow>[])
    : []),
];

export const movementColumns = (permissions: Permissions): readonly Column<MovementRow>[] => [
  ["日付", (row) => formatDate(row.movedOn)],
  ["区分", (row) => MOVEMENT_TYPE_LABELS[row.type] + (row.reversesId ? "(取消)" : "")],
  ["種類", (row) => ITEM_TYPE_LABELS[row.item.type]],
  ["コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["ロット番号", (row) => row.lot?.number ?? ""],
  ["倉庫", (row) => row.warehouse.name],
  ["数量", (row) => row.quantity.toString(), "number"],
  ["単位", (row) => row.item.unit],
  ["倉庫の残高", (row) => row.balanceAfter.toString(), "number"],
  ...(canViewAnyCost(permissions)
    ? ([
        ["単価", (row) => (canViewStockCost(permissions, row.item.type) ? row.unitCost.toString() : ""), "number"],
        ["金額", (row) => (canViewStockCost(permissions, row.item.type) ? row.amount.toString() : ""), "number"],
      ] as const satisfies readonly Column<MovementRow>[])
    : []),
  ["内容", (row) => row.reason],
  ["登録者", (row) => row.createdBy?.name ?? ""],
];

const MATERIAL_COST_COLUMNS: readonly Column<MaterialStockRow>[] = [
  ["平均仕入単価", (row) => row.unitCost?.toString() ?? "", "number"],
  ["在庫金額", (row) => row.value?.toString() ?? "", "number"],
];

export const materialStockColumns = (permissions: Permissions): readonly Column<MaterialStockRow>[] => [
  ["材料コード", ({ position }) => position.code],
  ["材料名", ({ position }) => position.name],
  ["区分", (row) => row.category.name],
  ["材質・仕様", (row) => row.specification],
  ["単位", ({ position }) => position.unit],
  ["倉庫", (row) => row.places.map((place) => place.warehouse).join("、")],
  ["棚番", (row) => row.places.map((place) => place.location || "未設定").join("、")],
  ["倉庫ごとの在庫数", (row) => row.places.map((place) => place.quantity.toString()).join("、")],
  ["手持ち", ({ position }) => position.onHand.toString(), "number"],
  ["引当", ({ position }) => position.allocated.toString(), "number"],
  ["使える在庫", ({ position }) => position.available.toString(), "number"],
  ["発注残", ({ position }) => position.onOrder.toString(), "number"],
  ["依頼中", ({ position }) => position.requested.toString(), "number"],
  ["安全在庫", ({ position }) => position.safetyStock.toString(), "number"],
  ["発注点", ({ position }) => position.reorderPoint.toString(), "number"],
  ...(canViewStockCost(permissions, "MATERIAL") ? MATERIAL_COST_COLUMNS : []),
  ["状況", ({ position }) => (position.shortage.gt(0) ? "不足" : position.needsReorder ? "手配が必要" : "充足")],
];

const PRODUCT_COST_COLUMNS: readonly Column<LotStockRow>[] = [
  ["評価単価", (row) => row.unitCost?.toString() ?? "", "number"],
  ["在庫金額", (row) => row.value?.toString() ?? "", "number"],
];

export const productStockColumns = (permissions: Permissions): readonly Column<LotStockRow>[] => [
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["区分", (row) => row.category.name],
  ["倉庫", (row) => row.warehouse.name],
  ["棚番", (row) => row.location],
  ["ロット番号", (row) => row.lot.number],
  ["製造日", (row) => formatDate(row.lot.producedOn)],
  ["製造指示番号", (row) => row.lot.productionOrder?.number ?? ""],
  ["手持ち", (row) => row.quantity.toString(), "number"],
  ["引当", (row) => row.reserved.toString(), "number"],
  ["使える在庫", (row) => row.available.toString(), "number"],
  ["単位", (row) => row.item.unit],
  ...(canViewStockCost(permissions, "PRODUCT") ? PRODUCT_COST_COLUMNS : []),
];

export const WAREHOUSE_COLUMNS: readonly Column<Prisma.WarehouseGetPayload<object>>[] = [
  ["倉庫コード", (row) => row.code],
  ["倉庫名", (row) => row.name],
  ["初期値にする品目", (row) => DEFAULT_ITEM_TYPE_LABELS[row.defaultItemType ?? "NONE"]],
];
