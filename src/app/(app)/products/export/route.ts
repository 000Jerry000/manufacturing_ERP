import { visibleProductColumns } from "@/features/products/columns";
import { listProductsForExport } from "@/features/products/queries";
import { productListSchema } from "@/features/products/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportCsv } from "@/server/csv-export";

export const GET = authorizedRoute("products.view", async (context, request) =>
  exportCsv(context, {
    entityType: "product",
    title: "製品一覧",
    columns: visibleProductColumns(context.actor.permissions),
    rows: await listProductsForExport(productListSchema.parse(searchParamsOf(request))),
  }),
);
