import { canViewProductCost, canViewSalesPrice } from "@/features/items/access";
import type { ProductRow } from "@/features/products/queries";
import { PRODUCT_CATEGORY_LABELS } from "@/features/products/schema";
import type { Column } from "@/lib/audit";
import type { Permission } from "@/lib/permissions";

const PRICE_COLUMN: Column<ProductRow> = ["標準販売単価", (row) => row.standardPrice.toString(), "number"];
const COST_COLUMN: Column<ProductRow> = ["標準原価", (row) => row.item.standardCost.toString(), "number"];

export const PRODUCT_COLUMNS: readonly Column<ProductRow>[] = [
  ["製品コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["区分", (row) => PRODUCT_CATEGORY_LABELS[row.category]],
  ["図番", (row) => row.drawingNumber],
  ["改訂", (row) => row.revision],
  ["得意先", (row) => row.customer?.name ?? ""],
  ["単位", (row) => row.item.unit],
  PRICE_COLUMN,
  COST_COLUMN,
  ["製造日数", (row) => String(row.item.leadTimeDays)],
  ["安全在庫", (row) => row.item.safetyStock.toString(), "number"],
  ["備考", (row) => row.item.notes],
  ["状態", (row) => (row.item.isActive ? "使用中" : "使用停止")],
];

export function visibleProductColumns(permissions: ReadonlySet<Permission>) {
  return PRODUCT_COLUMNS.filter(
    (column) =>
      (column !== PRICE_COLUMN || canViewSalesPrice(permissions)) &&
      (column !== COST_COLUMN || canViewProductCost(permissions)),
  );
}
