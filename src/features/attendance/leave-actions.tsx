import { Ban, CalendarPlus, Check, X } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { StatusBadge } from "@/components/common/status-badge";
import { approveLeaveAction, cancelLeaveAction, rejectLeaveAction, requestLeaveAction } from "@/features/attendance/actions";
import type { LeaveRequestRow } from "@/features/attendance/leave-queries";
import { LEAVE_REQUEST_STATUS, LEAVE_TYPE_LABELS } from "@/features/attendance/schema";
import type { LeaveRequestStatus } from "@/generated/prisma/enums";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDate } from "@/lib/format";
import type { CurrentUser } from "@/server/auth/session";

export function LeaveBadge({ status }: { status: LeaveRequestStatus }) {
  const { label, tone } = LEAVE_REQUEST_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

export const leavePeriod = (row: { startDate: Date; endDate: Date }) => {
  const [from, to] = [formatDate(row.startDate), formatDate(row.endDate)];
  return from === to ? from : `${from}〜${to}`;
};

type RequestLeaveButtonProps = {
  /** 申請する社員。代わりに申請するときは、社員を選ぶ */
  employee: { id: string; name: string } | null;
  employees?: { id: string; code: string; name: string }[];
  remaining?: number;
  isProxy?: boolean;
};

export function RequestLeaveButton({ employee, employees = [], remaining, isProxy = false }: RequestLeaveButtonProps) {
  const today = businessToday();
  return (
    <ActionButton
      action={requestLeaveAction}
      input={employee ? { employeeId: employee.id } : {}}
      variant={isProxy ? "outline" : "default"}
      success="休暇を申請しました"
      dialog={{
        title: isProxy ? "休暇を代わりに申請する" : "休暇の申請",
        description: `${employee && isProxy ? `${employee.name}さんの休暇を申請します。` : ""}期間の中の勤務する日が休暇になります。${
          remaining === undefined ? "" : `有給休暇の残りは${remaining}日です。`
        }`,
        confirmLabel: "申請する",
        fields: [
          ...(employee
            ? []
            : [
                {
                  name: "employeeId",
                  label: "社員",
                  type: "select" as const,
                  required: true,
                  options: employees.map((row) => ({ value: row.id, label: `${row.code} ${row.name}` })),
                },
              ]),
          {
            name: "type",
            label: "区分",
            type: "select",
            required: true,
            defaultValue: "PAID_LEAVE",
            options: optionsOf(LEAVE_TYPE_LABELS),
            hint: "半日有給は0.5日として数えます。特別休暇は、有給休暇の残りを使いません",
          },
          { name: "startDate", label: "開始日", type: "date", required: true, defaultValue: today },
          { name: "endDate", label: "終了日", type: "date", required: true, defaultValue: today },
          { name: "reason", label: "理由", type: "textarea" },
        ],
      }}
    >
      <CalendarPlus />
      {isProxy ? "代わりに申請" : "休暇を申請"}
    </ActionButton>
  );
}

/** 自分の休暇と、自分が申請したものは、ほかの人が承認する(システム管理者を除く) */
export const canApproveLeave = (row: LeaveRequestRow, user: CurrentUser) =>
  row.status === "PENDING" &&
  user.permissions.has("attendance.approve") &&
  (user.isAdmin || (user.employeeId !== row.employee.id && row.requestedById !== user.id));

/** 承認・却下・取消 */
export function LeaveDecision({ row, user }: { row: LeaveRequestRow; user: CurrentUser }) {
  const input = { id: row.id, version: row.version };
  const isOwn = user.employeeId === row.employee.id;
  const canApprove = canApproveLeave(row, user);
  const canCancel =
    (row.status === "PENDING" || row.status === "APPROVED") && (isOwn || user.permissions.has("attendance.edit"));
  return (
    <span className="inline-flex gap-1.5">
      {canCancel && (
        <ActionButton
          action={cancelLeaveAction}
          input={input}
          size="sm"
          variant="ghost"
          success="休暇を取り消しました"
          dialog={{
            title: "休暇を取り消す",
            description:
              row.status === "APPROVED" ? "承認された休暇を取り消し、勤怠の記録も元に戻します。" : "この申請を取り消します。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          取消
        </ActionButton>
      )}
      {canApprove && (
        <>
          <ActionButton
            action={rejectLeaveAction}
            input={input}
            size="sm"
            success="休暇の申請を却下しました"
            dialog={{
              title: "休暇の申請を却下する",
              description: `${row.employee.name}さんに理由を通知します。`,
              confirmLabel: "却下する",
              destructive: true,
              fields: [{ name: "reason", label: "却下の理由", type: "textarea", required: true }],
            }}
          >
            <X />
            却下
          </ActionButton>
          <ActionButton
            action={approveLeaveAction}
            input={input}
            size="sm"
            variant="default"
            success={`${row.employee.name}さんの休暇を承認しました`}
          >
            <Check />
            承認
          </ActionButton>
        </>
      )}
    </span>
  );
}
