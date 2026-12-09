import { ATTENDANCE_MONTH_COLUMNS } from "@/features/attendance/columns";
import { listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { monthLabel } from "@/lib/work-calendar";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) => {
  const params = attendanceListSchema.parse(searchParamsOf(request));
  return exportTable(context, request, {
    entityType: "attendance",
    title: `勤怠集計_${monthLabel(params.month)}`,
    columns: ATTENDANCE_MONTH_COLUMNS,
    rows: await listMonthlyAttendance(params),
    rowKey: (row) => row.employee.id,
  });
});
