import { type ProductCategoryRow, listProductCategoryUsage } from "@/features/categories/queries";
import { CATEGORY_COLUMNS } from "@/features/categories/service";
import type { Column } from "@/lib/audit";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

const COLUMNS: readonly Column<ProductCategoryRow>[] = [
  ...CATEGORY_COLUMNS,
  ["登録した製品", (row) => String(row._count.products), "number"],
];

export const GET = authorizedRoute("products.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "productCategory",
    title: "製品の区分",
    columns: COLUMNS,
    rows: await listProductCategoryUsage(),
  }),
);
