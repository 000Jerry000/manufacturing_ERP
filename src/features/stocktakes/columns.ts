import { canViewAllStockCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { locationCodeOf } from "@/features/locations/queries";
import { type StocktakeLineRow, differenceAmount, differenceOf } from "@/features/stocktakes/queries";
import { STOCKTAKE_STATUS } from "@/features/stocktakes/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import type { Permission } from "@/lib/permissions";

export const stocktakeColumns = (permissions: ReadonlySet<Permission>): readonly Column<StocktakeLineRow>[] => [
  ["棚卸番号", ({ stocktake }) => stocktake.number],
  ["棚卸日", ({ stocktake }) => formatDate(stocktake.countDate)],
  ["倉庫", ({ stocktake }) => stocktake.warehouse.name],
  ["種類", ({ line }) => ITEM_TYPE_LABELS[line.item.type]],
  ["品目コード", ({ line }) => line.item.code],
  ["品名", ({ line }) => line.item.name],
  ["ロット番号", ({ line }) => line.lot?.number ?? ""],
  ["棚番", ({ stocktake, line }) => locationCodeOf(line.item, stocktake.warehouseId)],
  ["帳簿数", ({ line }) => line.bookQuantity.toString(), "number"],
  ["実棚数", ({ line }) => line.countedQuantity?.toString() ?? "", "number"],
  ["差異", ({ line }) => differenceOf(line)?.toString() ?? "", "number"],
  ["単位", ({ line }) => line.item.unit],
  ...(canViewAllStockCost(permissions)
    ? ([["差異の金額", ({ line }) => differenceAmount(line).toString(), "number"]] as const satisfies readonly Column<StocktakeLineRow>[])
    : []),
  ["理由", ({ line }) => line.reason],
  ["数えた人", ({ line }) => line.countedBy?.name ?? ""],
  ["状態", ({ stocktake }) => STOCKTAKE_STATUS[stocktake.status].label],
];
