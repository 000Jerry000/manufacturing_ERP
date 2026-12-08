import type { SupplierPerformance } from "@/features/supplier-performance/queries";
import { SUPPLIER_CATEGORY_LABELS } from "@/features/suppliers/schema";
import type { Column } from "@/lib/audit";

const AMOUNT_COLUMN: Column<SupplierPerformance> = ["仕入高(税抜)", (row) => row.amount.toString(), "number"];

export const supplierPerformanceColumns = (showPrice: boolean): readonly Column<SupplierPerformance>[] => [
  ["仕入先コード", (row) => row.code],
  ["仕入先名", (row) => row.name],
  ["区分", (row) => SUPPLIER_CATEGORY_LABELS[row.category]],
  ["評価", (row) => row.rating ?? ""],
  ["入荷した明細", (row) => String(row.lines), "number"],
  ["うち納期内", (row) => String(row.onTime), "number"],
  ["納期遵守率(%)", (row) => row.onTimeRate?.toFixed(1) ?? "", "number"],
  ["遅れたときの平均日数", (row) => row.lateDays?.toString() ?? "", "number"],
  ["発注から入荷までの平均日数", (row) => row.averageDays?.toString() ?? "", "number"],
  ["不良のあった明細", (row) => String(row.defectLines), "number"],
  ["不良率(%)", (row) => row.defectRate?.toFixed(2) ?? "", "number"],
  ["納期を過ぎた発注残", (row) => String(row.overdue), "number"],
  ...(showPrice ? [AMOUNT_COLUMN] : []),
];
