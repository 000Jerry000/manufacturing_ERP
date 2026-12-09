import { type MaterialCategoryRow, listMaterialCategoryUsage } from "@/features/categories/queries";
import { CATEGORY_COLUMNS } from "@/features/categories/service";
import type { Column } from "@/lib/audit";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

const COLUMNS: readonly Column<MaterialCategoryRow>[] = [
  ...CATEGORY_COLUMNS,
  ["登録した材料", (row) => String(row._count.materials), "number"],
];

export const GET = authorizedRoute("materials.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "materialCategory",
    title: "材料の区分",
    columns: COLUMNS,
    rows: await listMaterialCategoryUsage(),
  }),
);
