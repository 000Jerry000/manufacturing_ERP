import { ROUTING_LIST_COLUMNS } from "@/features/routings/columns";
import { listRoutingsForExport } from "@/features/routings/queries";
import { routingListSchema } from "@/features/routings/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("products.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "product",
    title: "工程順序一覧",
    columns: ROUTING_LIST_COLUMNS,
    rows: await listRoutingsForExport(routingListSchema.parse(searchParamsOf(request))),
  }),
);
