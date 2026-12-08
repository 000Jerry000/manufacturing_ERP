import { DAILY_COLUMNS } from "@/features/attendance/columns";
import { listDailyAttendance } from "@/features/attendance/queries";
import { dailyListSchema } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) => {
  const params = dailyListSchema.parse(searchParamsOf(request));
  return exportTable(context, request, {
    entityType: "attendance",
    title: `日ごとの勤怠_${params.date}`,
    columns: DAILY_COLUMNS,
    rows: await listDailyAttendance(params),
    rowKey: null,
  });
});
