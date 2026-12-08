import { z } from "zod";
import { ATTENDANCE_DAY_COLUMNS } from "@/features/attendance/columns";
import { getMonthlyAttendance } from "@/features/attendance/queries";
import { monthParams } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { monthLabel } from "@/lib/work-calendar";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request, params) => {
  const id = z.uuid().safeParse(params.id);
  const { month } = monthParams.parse(searchParamsOf(request));
  const attendance = id.success ? await getMonthlyAttendance(id.data, month) : null;
  if (!attendance) return new Response("対象の社員が見つかりません", { status: 404 });
  return exportTable(context, request, {
    entityType: "attendance",
    title: `勤怠_${attendance.employee.name}_${monthLabel(month)}`,
    columns: ATTENDANCE_DAY_COLUMNS,
    rows: attendance.days,
    rowKey: null,
  });
});
