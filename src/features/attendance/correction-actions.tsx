import { Check, Pencil, Undo2, X } from "lucide-react";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { StatusBadge } from "@/components/common/status-badge";
import {
  approveCorrectionAction,
  correctAttendanceAction,
  rejectCorrectionAction,
  requestCorrectionAction,
  withdrawCorrectionAction,
} from "@/features/attendance/actions";
import { punchedBreakMinutes } from "@/features/attendance/calc";
import type { AttendanceDayRow } from "@/features/attendance/columns";
import type { CorrectionRow } from "@/features/attendance/queries";
import { CORRECTION_STATUS, CORRECTION_TYPE_LABELS, hasTimes } from "@/features/attendance/schema";
import type { WorkHours } from "@/features/schedules/schedule";
import type { AttendanceCorrectionStatus } from "@/generated/prisma/enums";
import { optionsOf } from "@/lib/fields";
import { formatTime } from "@/lib/format";
import { weekdayLabel } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";

export function CorrectionBadge({ status }: { status: AttendanceCorrectionStatus }) {
  const { label, tone } = CORRECTION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

export const dayLabel = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;

type CorrectDayButtonProps = {
  employee: { id: string; name: string };
  day: Pick<AttendanceDayRow, "date" | "record" | "schedule" | "isMissing">;
  /** 勤務時間が決まっていない日に、初期値にする時刻 */
  standardHours: WorkHours;
  /** 勤怠を管理する人が、承認を受けずに直す */
  isDirect: boolean;
};

/** 1 日分の修正。本人は申請し、勤怠を管理する人は直接直す */
export function CorrectDayButton({ employee, day, standardHours, isDirect }: CorrectDayButtonProps) {
  const { date, record, schedule, isMissing } = day;
  // 休暇の申請から登録した日は、休暇を取り消して直す
  if (record?.leaveRequestId && !hasTimes(record.type)) return null;
  const hours = schedule.hours ?? standardHours;
  const time = (value: Date | null | undefined, standard: string) => (value ? formatTime(value) : standard);
  const types = optionsOf(CORRECTION_TYPE_LABELS).filter(
    ({ value }) =>
      value === "WORK" ||
      (value === "HALF_LEAVE" && record?.type === "HALF_LEAVE") ||
      (value === "ABSENCE" && schedule.isWorking) ||
      (value === "DELETE" && record),
  );
  // 退勤だけを忘れた日は、打刻した休憩を残せるように、その合計を初期値にする
  const breakMinutes = record?.clockOutAt
    ? record.breakMinutes
    : punchedBreakMinutes(record?.breaks ?? []) || hours.breakMinutes;
  const current = types.some(({ value }) => value === record?.type) ? record!.type : "WORK";
  const fields: ActionField[] = [
    { name: "type", label: "区分", type: "select", required: true, defaultValue: current, options: types },
    { name: "startTime", label: "出勤", type: "time", defaultValue: time(record?.clockInAt, hours.startTime) },
    { name: "endTime", label: "退勤", type: "time", defaultValue: time(record?.clockOutAt, hours.endTime) },
    {
      name: "breakMinutes",
      label: "休憩",
      type: "decimal",
      suffix: "分",
      defaultValue: String(breakMinutes),
    },
    { name: "notes", label: "備考", defaultValue: record?.notes },
    {
      name: "reason",
      label: "修正の理由",
      type: "textarea",
      required: true,
      hint: "例: 退勤の打刻を忘れたため。修正前の内容と一緒に残ります",
    },
  ];
  return (
    <ActionButton
      action={isDirect ? correctAttendanceAction : requestCorrectionAction}
      input={{ employeeId: employee.id, workDate: date }}
      size="sm"
      variant={isMissing ? "outline" : "ghost"}
      success={isDirect ? `${employee.name}さんの${dayLabel(date)}の勤怠を修正しました` : `${dayLabel(date)}の修正を申請しました`}
      dialog={{
        title: isDirect
          ? `${employee.name}さんの${dayLabel(date)}(${weekdayLabel(date)})の勤怠`
          : `${dayLabel(date)}(${weekdayLabel(date)})の修正を申請`,
        description: isDirect
          ? "欠勤では、時刻と休憩は使いません。退勤が出勤より早い時刻なら、翌日の退勤とみなします。"
          : "承認されると、記録に反映します。退勤が出勤より早い時刻なら、翌日の退勤とみなします。",
        confirmLabel: isDirect ? "修正する" : "申請する",
        fields,
      }}
    >
      <Pencil />
      <span>
        <span className="sr-only">
          {isDirect && `${employee.name}さんの`}
          {dayLabel(date)}の
        </span>
        {isDirect ? "修正" : "修正を申請"}
      </span>
    </ActionButton>
  );
}

/** 自分の勤怠と、自分が申請したものは、ほかの人が承認する(システム管理者を除く) */
export const canApproveCorrection = (row: CorrectionRow, user: CurrentUser) =>
  row.status === "PENDING" &&
  user.permissions.has("attendance.approve") &&
  (user.isAdmin || (user.employeeId !== row.employee.id && row.requestedById !== user.id));

/** 承認と却下 */
export function CorrectionDecision({ row, user }: { row: CorrectionRow; user: CurrentUser }) {
  if (row.status !== "PENDING") return null;
  const input = { id: row.id, version: row.version };
  const isOwn = user.employeeId === row.employee.id;
  const canApprove = canApproveCorrection(row, user);
  return (
    <span className="inline-flex gap-1.5">
      {isOwn && (
        <ActionButton action={withdrawCorrectionAction} input={input} size="sm" variant="ghost" success="申請を取り下げました">
          <Undo2 />
          取り下げ
        </ActionButton>
      )}
      {canApprove && (
        <>
          <ActionButton
            action={rejectCorrectionAction}
            input={input}
            size="sm"
            success="修正の申請を却下しました"
            dialog={{
              title: "修正の申請を却下する",
              description: `${row.employee.name}さんに理由を通知します。勤怠の記録は変わりません。`,
              confirmLabel: "却下する",
              destructive: true,
              fields: [{ name: "reason", label: "却下の理由", type: "textarea", required: true }],
            }}
          >
            <X />
            却下
          </ActionButton>
          <ActionButton
            action={approveCorrectionAction}
            input={input}
            size="sm"
            variant="default"
            success={`${row.employee.name}さんの勤怠を修正しました`}
          >
            <Check />
            承認
          </ActionButton>
        </>
      )}
    </span>
  );
}
