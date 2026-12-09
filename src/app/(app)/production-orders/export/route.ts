import { PRODUCTION_LIST_COLUMNS } from "@/features/production/columns";
import { listProductionOrdersForExport } from "@/features/production/queries";
import { productionListSchema } from "@/features/production/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("productionOrders.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "productionOrder",
    title: "製造指示一覧",
    columns: PRODUCTION_LIST_COLUMNS,
    rows: await listProductionOrdersForExport(productionListSchema.parse(searchParamsOf(request))),
  }),
);
