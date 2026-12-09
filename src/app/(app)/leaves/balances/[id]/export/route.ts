import { z } from "zod";
import { LEAVE_LEDGER_COLUMNS } from "@/features/attendance/leave-columns";
import { findLeaveAccountByRoute, leaveLedger } from "@/features/attendance/leave-queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request, params) => {
  const id = z.uuid().safeParse(params.id);
  const account = id.success ? await findLeaveAccountByRoute(id.data) : null;
  if (!account) return new Response("対象の社員が見つかりません", { status: 404 });
  return exportTable(context, request, {
    entityType: "leaveGrant",
    title: `年次有給休暇管理簿_${account.employee.name}`,
    columns: LEAVE_LEDGER_COLUMNS,
    rows: leaveLedger(account),
  });
});
