import type { MaterialRow } from "@/features/materials/queries";
import { MATERIAL_CATEGORY_LABELS } from "@/features/materials/schema";
import type { Column } from "@/lib/audit";

const COST_COLUMN: Column<MaterialRow> = ["標準仕入単価", (row) => row.item.standardCost.toString(), "number"];

export const MATERIAL_COLUMNS: readonly Column<MaterialRow>[] = [
  ["材料コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["区分", (row) => MATERIAL_CATEGORY_LABELS[row.category]],
  ["材質", (row) => row.grade],
  ["形状・寸法", (row) => row.dimensions],
  ["単位", (row) => row.item.unit],
  COST_COLUMN,
  ["標準仕入先", (row) => row.defaultSupplier?.name ?? ""],
  ["発注単位", (row) => row.orderLot.toString(), "number"],
  ["調達日数", (row) => String(row.item.leadTimeDays)],
  ["安全在庫", (row) => row.item.safetyStock.toString(), "number"],
  ["備考", (row) => row.item.notes],
  ["状態", (row) => (row.item.isActive ? "使用中" : "使用停止")],
];

export const MATERIAL_COLUMNS_WITHOUT_COST = MATERIAL_COLUMNS.filter((column) => column !== COST_COLUMN);
