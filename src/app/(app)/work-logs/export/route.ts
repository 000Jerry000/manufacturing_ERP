import { canViewProcessRate } from "@/features/items/access";
import { workLogColumns } from "@/features/work-logs/columns";
import { listWorkLogsForExport } from "@/features/work-logs/queries";
import { workLogListSchema } from "@/features/work-logs/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("workLogs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "workLog",
    title: "作業実績",
    columns: workLogColumns(canViewProcessRate(context.actor.permissions)),
    rows: await listWorkLogsForExport(workLogListSchema.parse(searchParamsOf(request))),
  }),
);
