import { DEFECT_REPORT_COLUMNS } from "@/features/defect-reports/columns";
import { listDefectReportsForExport } from "@/features/defect-reports/queries";
import { defectReportListSchema } from "@/features/defect-reports/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "defectReport",
    title: "不適合",
    columns: DEFECT_REPORT_COLUMNS,
    rows: await listDefectReportsForExport(defectReportListSchema.parse(searchParamsOf(request))),
  }),
);
