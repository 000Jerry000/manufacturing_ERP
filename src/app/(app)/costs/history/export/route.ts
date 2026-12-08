import { COST_HISTORY_COLUMNS } from "@/features/costs/columns";
import { listCostHistoryForExport } from "@/features/costs/queries";
import { costHistorySchema } from "@/features/costs/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("costs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "productionOrder",
    title: "原価の確定の記録",
    columns: COST_HISTORY_COLUMNS,
    rows: await listCostHistoryForExport(costHistorySchema.parse(searchParamsOf(request))),
  }),
);
