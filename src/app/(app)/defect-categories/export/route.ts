import { type DefectCategoryRow, defectUsage, listDefectCategories } from "@/features/categories/queries";
import { CATEGORY_COLUMNS } from "@/features/categories/service";
import type { Column } from "@/lib/audit";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

const COLUMNS: readonly Column<DefectCategoryRow>[] = [
  ...CATEGORY_COLUMNS,
  ["使った件数", (row) => String(defectUsage(row)), "number"],
];

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "defectCategory",
    title: "不良の分類",
    columns: COLUMNS,
    rows: await listDefectCategories(),
  }),
);
