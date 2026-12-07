import { completionColumns } from "@/features/completions/columns";
import { listCompletionsForExport } from "@/features/completions/queries";
import { COMPLETION_VIEWS, completionListSchema } from "@/features/completions/schema";
import { canViewProductCost } from "@/features/items/access";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("productionOrders.view", async (context, request) => {
  const params = completionListSchema.parse(searchParamsOf(request));
  return exportTable(context, request, {
    entityType: "productionOrder",
    title: `生産の完成_${COMPLETION_VIEWS[params.view]}`,
    columns: completionColumns(canViewProductCost(context.actor.permissions)),
    rows: await listCompletionsForExport(params),
  });
});
