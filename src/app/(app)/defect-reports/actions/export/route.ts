import { ACTION_COLUMNS } from "@/features/defect-reports/columns";
import { listActionsForExport } from "@/features/defect-reports/queries";
import { actionListSchema } from "@/features/defect-reports/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "defectReport",
    title: "不適合の対策",
    columns: ACTION_COLUMNS,
    rows: await listActionsForExport(actionListSchema.parse(searchParamsOf(request))),
  }),
);
