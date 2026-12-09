import { canViewProcessRate } from "@/features/items/access";
import { processColumns } from "@/features/processes/columns";
import { listProcessesForExport } from "@/features/processes/queries";
import { processListSchema } from "@/features/processes/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("processes.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "process",
    title: "工程一覧",
    columns: processColumns(canViewProcessRate(context.actor.permissions)),
    rows: await listProcessesForExport(processListSchema.parse(searchParamsOf(request))),
  }),
);
