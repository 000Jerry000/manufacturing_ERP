import { CORRECTION_COLUMNS } from "@/features/attendance/columns";
import { listCorrectionsForExport } from "@/features/attendance/queries";
import { correctionListSchema } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "attendanceCorrection",
    title: "勤怠の修正",
    columns: CORRECTION_COLUMNS,
    rows: await listCorrectionsForExport(correctionListSchema.parse(searchParamsOf(request))),
  }),
);
