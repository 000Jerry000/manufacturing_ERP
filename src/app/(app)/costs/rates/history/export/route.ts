import { RATE_HISTORY_COLUMNS } from "@/features/cost-rates/columns";
import { listRateHistoryForExport } from "@/features/cost-rates/queries";
import { rateHistorySchema } from "@/features/cost-rates/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("costs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "costRate",
    title: "単価の履歴",
    columns: RATE_HISTORY_COLUMNS,
    rows: await listRateHistoryForExport(rateHistorySchema.parse(searchParamsOf(request))),
  }),
);
