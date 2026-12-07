import type { InventoryRow, MovementRow } from "@/features/inventory/queries";
import { DEFAULT_ITEM_TYPE_LABELS, MOVEMENT_TYPE_LABELS } from "@/features/inventory/schema";
import { canViewStockCost } from "@/features/items/access";
import type { Prisma } from "@/generated/prisma/client";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import type { Permission } from "@/lib/permissions";

type Permissions = ReadonlySet<Permission>;

const canViewAnyCost = (permissions: Permissions) =>
  canViewStockCost(permissions, "MATERIAL") || canViewStockCost(permissions, "PRODUCT");

const typeLabel = (type: "PRODUCT" | "MATERIAL") => (type === "MATERIAL" ? "材料" : "製品");

export const inventoryColumns = (permissions: Permissions): readonly Column<InventoryRow>[] => [
  ["種類", (row) => typeLabel(row.type)],
  ["コード", (row) => row.code],
  ["品名", (row) => row.name],
  ["単位", (row) => row.unit],
  ["手持ち", (row) => row.onHand.toString(), "number"],
  ["引当", (row) => row.allocated.toString(), "number"],
  ["使える在庫", (row) => row.available.toString(), "number"],
  ["計画中の所要", (row) => row.planned.toString(), "number"],
  ["発注残", (row) => row.onOrder.toString(), "number"],
  ["製造中", (row) => row.inProduction.toString(), "number"],
  ["安全在庫", (row) => row.safetyStock.toString(), "number"],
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
  ["種類", (row) => typeLabel(row.item.type)],
  ["コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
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

export const WAREHOUSE_COLUMNS: readonly Column<Prisma.WarehouseGetPayload<object>>[] = [
  ["倉庫コード", (row) => row.code],
  ["倉庫名", (row) => row.name],
  ["初期値にする品目", (row) => DEFAULT_ITEM_TYPE_LABELS[row.defaultItemType ?? "NONE"]],
];
