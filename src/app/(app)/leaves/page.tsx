import { Check } from "lucide-react";
import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Notice } from "@/components/common/notice";
import { approveLeavesAction } from "@/features/attendance/actions";
import { LeaveNav } from "@/features/attendance/attendance-nav";
import { LeaveBadge, LeaveDecision, RequestLeaveButton, leavePeriod, canApproveLeave } from "@/features/attendance/leave-actions";
import { listLeaveAccounts, listLeaveRequests } from "@/features/attendance/leave-queries";
import { LEAVE_REQUEST_STATUS, LEAVE_TYPE_LABELS, leaveBalanceListSchema, leaveListSchema } from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { filterOptionsOf, recordFilterOptions, statusFilterOptions } from "@/lib/fields";
import { formatDateTime, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "休暇の申請" };

export default async function LeavesPage({ searchParams }: PageProps<"/leaves">) {
  const user = await requirePermission("attendance.view");
  const params = leaveListSchema.parse(await searchParams);
  const [{ total, pending, rows }, departments, accounts] = await Promise.all([
    listLeaveRequests(params),
    listDepartments(),
    listLeaveAccounts(leaveBalanceListSchema.parse({})),
  ]);
  const remaining = new Map(accounts.map((row) => [row.employee.id, row.balance.remaining]));

  return (
    <DataList
      title="休暇の申請"
      description="社員が申請した休暇を確認し、承認します。承認すると、期間中の勤務する日が休暇になります。"
      path="/leaves"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.employee.name} ${leavePeriod(row)}`}
      bulkActions={[
        {
          label: "承認",
          icon: <Check />,
          action: approveLeavesAction,
          description: "期間中の勤務する日を休暇にし、申請した人に通知します。",
          target: (row) => (canApproveLeave(row, user) ? { id: row.id, version: row.version } : null),
        },
      ]}
      empty="条件に一致する休暇の申請はありません。"
      actions={
        user.permissions.has("attendance.edit") && (
          <RequestLeaveButton employee={null} employees={accounts.map((row) => row.employee)} isProxy />
        )
      }
      filters={[
        { type: "text", name: "q", label: "社員番号・氏名" },
        { type: "select", name: "department", label: "部署", options: recordFilterOptions(departments) },
        { type: "select", name: "type", label: "区分", options: filterOptionsOf(LEAVE_TYPE_LABELS) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(LEAVE_REQUEST_STATUS) },
        { type: "date", name: "from", label: "期間(から)" },
        { type: "date", name: "to", label: "期間(まで)" },
      ]}
      columns={[
        {
          label: "社員",
          value: (row) => (
            <>
              <PrimaryLink href={`/attendance/${row.employee.id}?month=${toIsoDate(row.startDate).slice(0, 7)}`}>
                {row.employee.name}
              </PrimaryLink>
              <span className="block text-xs text-muted-foreground">{row.employee.department.name}</span>
            </>
          ),
        },
        { label: "状態", value: (row) => <LeaveBadge status={row.status} /> },
        { label: "区分", value: (row) => LEAVE_TYPE_LABELS[row.type] },
        { label: "期間", sortKey: "startDate", className: "tabular-nums", value: leavePeriod },
        { label: "日数", sortKey: "days", align: "right", value: (row) => `${row.days}日` },
        {
          label: "有給の残り",
          align: "right",
          value: (row) => (remaining.has(row.employee.id) ? `${remaining.get(row.employee.id)}日` : "–"),
        },
        {
          label: "理由",
          className: "min-w-40 max-w-64 whitespace-normal",
          value: (row) => (
            <>
              {row.reason || "–"}
              {(row.rejectionReason || row.cancelReason) && (
                <span className="block text-xs text-muted-foreground">
                  {row.rejectionReason ? `却下: ${row.rejectionReason}` : `取消: ${row.cancelReason}`}
                </span>
              )}
            </>
          ),
        },
        {
          label: "申請",
          sortKey: "createdAt",
          value: (row) => (
            <>
              {row.requestedBy?.name ?? "システム"}
              <span className="block text-xs text-muted-foreground tabular-nums">{formatDateTime(row.createdAt)}</span>
            </>
          ),
        },
        { label: "承認した人", value: (row) => row.approvedBy?.name ?? "–" },
        { label: "操作", align: "action", value: (row) => <LeaveDecision row={row} user={user} /> },
      ]}
    >
      <LeaveNav current="/leaves" />
      {pending > 0 && params.status !== "PENDING" && <Notice>承認を待っている休暇が{pending}件あります。</Notice>}
    </DataList>
  );
}
