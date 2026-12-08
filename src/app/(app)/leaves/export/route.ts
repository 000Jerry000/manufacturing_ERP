import { LEAVE_COLUMNS } from "@/features/attendance/leave-columns";
import { listLeaveRequestsForExport } from "@/features/attendance/leave-queries";
import { leaveListSchema } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "leaveRequest",
    title: "休暇の申請",
    columns: LEAVE_COLUMNS,
    rows: await listLeaveRequestsForExport(leaveListSchema.parse(searchParamsOf(request))),
  }),
);
