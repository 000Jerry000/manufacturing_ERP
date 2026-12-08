import { priorSaleColumns } from "@/features/prior-sales/columns";
import { listPriorSalesForExport } from "@/features/prior-sales/queries";
import { priorSaleListSchema } from "@/features/prior-sales/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("sales.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "priorSale",
    title: "導入前の売上",
    columns: priorSaleColumns(context.actor.permissions.has("costs.view")),
    rows: await listPriorSalesForExport(priorSaleListSchema.parse(searchParamsOf(request))),
  }),
);
