import { PRODUCT_COST_COLUMNS } from "@/features/costs/columns";
import { listProductCosts } from "@/features/costs/queries";
import { productCostSchema } from "@/features/costs/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("costs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "product",
    title: "製品ごとの原価",
    columns: PRODUCT_COST_COLUMNS,
    rowKey: (row) => row.item.id,
    rows: await listProductCosts(productCostSchema.parse(searchParamsOf(request))),
  }),
);
