import { visibleProductColumns } from "@/features/products/columns";
import { listProductsForExport } from "@/features/products/queries";
import { productListSchema } from "@/features/products/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("products.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "product",
    title: "製品一覧",
    columns: visibleProductColumns(context.actor.permissions),
    rows: await listProductsForExport(productListSchema.parse(searchParamsOf(request))),
  }),
);
