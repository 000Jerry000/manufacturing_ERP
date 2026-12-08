import { SCHEDULE_COLUMNS } from "@/features/schedules/columns";
import { listScheduleDaysForExport } from "@/features/schedules/queries";
import { scheduleListSchema } from "@/features/schedules/schema";
import { searchParamsOf } from "@/lib/list-params";
import { monthLabel } from "@/lib/work-calendar";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) => {
  const params = scheduleListSchema.parse(searchParamsOf(request));
  return exportTable(context, request, {
    entityType: "employeeShift",
    title: `勤務予定_${monthLabel(params.month)}`,
    columns: SCHEDULE_COLUMNS,
    rows: await listScheduleDaysForExport(params),
    rowKey: null,
  });
});
