import { COST_COLUMNS } from "@/features/costs/columns";
import { listCostsForExport } from "@/features/costs/queries";
import { costListSchema } from "@/features/costs/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("costs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "productionOrder",
    title: "製造原価",
    columns: COST_COLUMNS,
    rows: await listCostsForExport(costListSchema.parse(searchParamsOf(request))),
  }),
);
