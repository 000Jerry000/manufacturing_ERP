import { LEAVE_BALANCE_COLUMNS } from "@/features/attendance/leave-columns";
import { listLeaveAccounts } from "@/features/attendance/leave-queries";
import { leaveBalanceListSchema } from "@/features/attendance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "leaveGrant",
    title: "有給休暇の残日数",
    columns: LEAVE_BALANCE_COLUMNS,
    rows: await listLeaveAccounts(leaveBalanceListSchema.parse(searchParamsOf(request))),
    rowKey: null,
  }),
);
