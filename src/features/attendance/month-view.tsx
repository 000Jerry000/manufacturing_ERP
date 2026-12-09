import { Check, RotateCcw, Send, Undo2, X } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { DataTable, TableCard } from "@/components/common/data-table";
import { Notice } from "@/components/common/notice";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  approveAttendanceAction,
  requestAttendanceApprovalAction,
  returnAttendanceAction,
  withdrawAttendanceAction,
} from "@/features/attendance/actions";
import { clockTime, correctionAfter, correctionBefore } from "@/features/attendance/columns";
import { CorrectDayButton, CorrectionBadge, CorrectionDecision } from "@/features/attendance/correction-actions";
import { LeaveBadge, LeaveDecision, leavePeriod } from "@/features/attendance/leave-actions";
import { findLeaveAccount, listLeaveRequestsIn } from "@/features/attendance/leave-queries";
import {
  type MonthlyAttendance,
  calendarNames,
  listCorrectionsOf,
  workLogMinutesByDate,
} from "@/features/attendance/queries";
import {
  ATTENDANCE_MONTH_STATUS,
  ATTENDANCE_TYPE_LABELS,
  ATTENDANCE_TYPE_TONES,
  LEAVE_TYPE_LABELS,
} from "@/features/attendance/schema";
import { hoursText } from "@/features/schedules/schedule";
import type { CompanySettingInput } from "@/features/settings/schema";
import type { AttendanceMonthStatus } from "@/generated/prisma/enums";
import { businessToday, formatDate, formatDateTime, formatMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { weekdayLabel, weekdayOf } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";

export function AttendanceMonthBadge({ status }: { status: AttendanceMonthStatus }) {
  const { label, tone } = ATTENDANCE_MONTH_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/** 本人か、勤怠を管理する人だけが申請できる */
const canChange = (attendance: MonthlyAttendance, user: CurrentUser) =>
  user.employeeId === attendance.employee.id || user.permissions.has("attendance.edit");

/** 自分の勤怠と、自分が申請した勤怠は、ほかの人が承認する(システム管理者を除く) */
export const canApproveAttendance = ({ sheet, employee }: MonthlyAttendance, user: CurrentUser) =>
  user.permissions.has("attendance.approve") &&
  (user.isAdmin || (user.employeeId !== employee.id && sheet?.requestedById !== user.id));

export function AttendanceMonthActions({ attendance, user }: { attendance: MonthlyAttendance; user: CurrentUser }) {
  const { sheet, status, missingDates } = attendance;
  if (!sheet) return null;
  const target = { id: sheet.id, version: sheet.version };
  const canApprove = canApproveAttendance(attendance, user);
  const hasRecords = attendance.days.some((day) => day.record);

  return (
    <>
      {status === "OPEN" && canChange(attendance, user) && missingDates.length === 0 && attendance.pendingCorrections === 0 && hasRecords && (
        <ActionButton
          action={requestAttendanceApprovalAction}
          input={target}
          variant="default"
          success="勤怠の承認を申請しました"
          dialog={{
            title: "この月の勤怠を申請しますか?",
            description: "申請すると、承認されるか取り下げるまで、この月の勤怠は変更できません。",
            confirmLabel: "申請する",
          }}
        >
          <Send />
          承認を申請
        </ActionButton>
      )}
      {status === "PENDING" && canChange(attendance, user) && (
        <ActionButton action={withdrawAttendanceAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={returnAttendanceAction}
            input={target}
            success="勤怠を差し戻しました"
            dialog={{
              title: "勤怠を差し戻す",
              description: "本人に理由を通知し、勤怠を直せるようにします。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton action={approveAttendanceAction} input={target} variant="default" success="勤怠を承認しました">
            <Check />
            承認
          </ActionButton>
        </>
      )}
      {status === "APPROVED" && canApprove && (
        <ActionButton
          action={returnAttendanceAction}
          input={target}
          success="承認を取り消しました"
          dialog={{
            title: "勤怠の承認を取り消す",
            description: "入力中に戻し、直したあとでもう一度申請できるようにします。",
            confirmLabel: "承認を取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取り消す理由", type: "textarea", required: true }],
          }}
        >
          <RotateCcw />
          承認を取消
        </ActionButton>
      )}
    </>
  );
}

type AttendanceMonthViewProps = {
  attendance: MonthlyAttendance;
  user: CurrentUser;
  setting: CompanySettingInput;
};

/** 1 か月分の勤怠。本人の画面と、管理する人の画面で同じものを使う */
export async function AttendanceMonthView({ attendance, user, setting }: AttendanceMonthViewProps) {
  const { sheet, status, totals, days, missingDates, employee, month } = attendance;
  const [names, workLogs, corrections, leaves, account] = await Promise.all([
    calendarNames(month),
    workLogMinutesByDate(employee.id, month),
    listCorrectionsOf(employee.id, month),
    listLeaveRequestsIn({ month, employeeId: employee.id }),
    findLeaveAccount(employee.id),
  ]);
  const today = businessToday();
  const isOwn = user.employeeId === employee.id;
  // 勤怠を管理する人も、自分の記録は申請して直す。システム管理者だけは直接直せる
  const isDirect = user.permissions.has("attendance.edit") && (!isOwn || user.isAdmin);
  const isEditable = status === "OPEN" && (isOwn || isDirect);
  const pastMissing = missingDates.filter((date) => date < today);
  const standardHours = {
    startTime: setting.workStartTime,
    endTime: setting.workEndTime,
    breakMinutes: setting.breakMinutes,
  };

  return (
    <>
      {status === "OPEN" && sheet?.rejectionReason && (
        <Notice tone="warning">入力中に戻されました。理由: {sheet.rejectionReason}</Notice>
      )}
      {status === "OPEN" && pastMissing.length > 0 && (
        <Notice>
          出勤か退勤の記録がない日が{pastMissing.length}日あります。
          {isDirect ? "「修正」から" : "「修正を申請」から"}登録すると、この月の承認を申請できます。
        </Notice>
      )}
      <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-5">
        {(
          [
            ["出勤", `${totals.workDays}日`],
            ["休暇", `${totals.leaveDays}日`, `有給休暇の残り ${account.balance.remaining}日`],
            ["欠勤", `${totals.absenceDays}日`],
            ["遅刻", `${totals.lateCount}回`, totals.lateCount > 0 && formatMinutes(totals.lateMinutes)],
            ["早退", `${totals.earlyCount}回`, totals.earlyCount > 0 && formatMinutes(totals.earlyMinutes)],
            [
              "勤務時間",
              formatMinutes(totals.workedMinutes),
              attendance.plannedMinutes > 0 && `予定 ${formatMinutes(attendance.plannedMinutes)}`,
            ],
            ["残業", formatMinutes(totals.overtimeMinutes)],
            ["休日勤務", formatMinutes(totals.holidayMinutes)],
            ["深夜", formatMinutes(totals.lateNightMinutes)],
            ["記録もれ", `${pastMissing.length}日`],
          ] as [string, string, (string | false)?][]
        ).map(([label, value, note]) => (
          <div key={label} className="bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
            {note && <dd className="text-xs text-muted-foreground tabular-nums">{note}</dd>}
          </div>
        ))}
      </dl>
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 py-3">
          <CardTitle>日ごとの記録</CardTitle>
          <p className="text-xs text-muted-foreground">
            {sheet?.approvedAt && `${sheet.approvedBy?.name ?? "システム"}が ${formatDateTime(sheet.approvedAt)} に承認`}
          </p>
        </CardHeader>
        <DataTable
          rows={days}
          rowKey={(day) => day.date}
          empty="記録はありません。"
          rowClassName={(day) => cn(!day.schedule.isWorking && "bg-surface", day.date === today && "bg-accent")}
          columns={[
            {
              label: "日付",
              value: (day) => (
                <span className={cn("tabular-nums", weekdayOf(day.date) === 0 && "text-destructive")}>
                  {day.date.slice(5).replace("-", "/")}({weekdayLabel(day.date)})
                  {names.has(day.date) && (
                    <span className="ml-2 text-xs text-muted-foreground">{names.get(day.date)}</span>
                  )}
                </span>
              ),
            },
            {
              label: "予定",
              value: ({ schedule, isEmployed }) =>
                isEmployed && (
                  <span className="text-muted-foreground tabular-nums">
                    {schedule.hours ? hoursText(schedule.hours) : schedule.isWorking ? "–" : "休み"}
                    {schedule.patternName && <span className="block text-xs">{schedule.patternName}</span>}
                  </span>
                ),
            },
            {
              label: "区分",
              value: (day) =>
                day.record ? (
                  <StatusBadge tone={ATTENDANCE_TYPE_TONES[day.record.type]}>
                    {ATTENDANCE_TYPE_LABELS[day.record.type]}
                  </StatusBadge>
                ) : day.isMissing && day.date < today ? (
                  <StatusBadge tone="warning">記録なし</StatusBadge>
                ) : null,
            },
            { label: "出勤", align: "right", value: (day) => clockTime(day.date, day.record?.clockInAt ?? null) },
            {
              label: "退勤",
              align: "right",
              value: (day) =>
                day.record?.clockInAt && !day.record.clockOutAt && day.date < today ? (
                  <StatusBadge tone="warning">退勤もれ</StatusBadge>
                ) : (
                  clockTime(day.date, day.record?.clockOutAt ?? null)
                ),
            },
            {
              label: "休憩",
              align: "right",
              value: ({ date, record }) =>
                record?.clockOutAt && (
                  <>
                    {formatMinutes(record.breakMinutes)}
                    {record.breaks.map((row) => (
                      <span key={row.id} className="block text-xs text-muted-foreground">
                        {clockTime(date, row.startedAt)}〜{clockTime(date, row.endedAt)}
                      </span>
                    ))}
                  </>
                ),
            },
            { label: "勤務時間", align: "right", value: (day) => minutesCell(day.totals.workedMinutes) },
            { label: "残業", align: "right", value: (day) => minutesCell(day.totals.overtimeMinutes) },
            { label: "休日", align: "right", value: (day) => minutesCell(day.totals.holidayMinutes) },
            { label: "深夜", align: "right", value: (day) => minutesCell(day.totals.lateNightMinutes) },
            { label: "作業実績", align: "right", value: (day) => minutesCell(workLogs.get(day.date) ?? 0) },
            {
              label: "備考",
              className: "min-w-40 max-w-60 whitespace-normal",
              value: (day) => (
                <>
                  {day.totals.lateCount > 0 && (
                    <span className="mr-2 text-xs font-bold text-warning">遅刻{day.totals.lateMinutes}分</span>
                  )}
                  {day.totals.earlyCount > 0 && (
                    <span className="mr-2 text-xs font-bold text-warning">早退{day.totals.earlyMinutes}分</span>
                  )}
                  {day.record?.notes || day.schedule.notes}
                  {day.record?.isManual && <span className="ml-1 text-xs text-muted-foreground">(修正あり)</span>}
                </>
              ),
            },
            isEditable && {
              label: "操作",
              align: "action",
              value: (day) =>
                day.correction ? (
                  <StatusBadge tone="warning">修正の承認待ち</StatusBadge>
                ) : (
                  day.isEmployed &&
                  day.date <= today && (
                    <CorrectDayButton employee={employee} day={day} standardHours={standardHours} isDirect={isDirect} />
                  )
                ),
            },
          ]}
        />
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        残業は、勤務する日に{formatMinutes(setting.overtimeAfterMinutes)}を超えて働いた時間です。休みの日の勤務は、すべて休日勤務に含めます。
        遅刻と早退は、その日の予定と比べます。深夜は22時から翌5時までです。
      </p>
      {corrections.length > 0 && (
        <TableCard
          className="mt-4"
          title="勤怠の修正"
          rows={corrections}
          rowKey={(row) => row.id}
          empty="修正はありません。"
          columns={[
            { label: "対象の日", value: (row) => formatDate(row.workDate) },
            { label: "修正前", value: correctionBefore },
            { label: "修正後", value: correctionAfter },
            {
              label: "理由",
              className: "min-w-48 whitespace-normal",
              value: (row) => (
                <>
                  {row.reason}
                  {row.rejectionReason && (
                    <span className="block text-xs text-destructive">却下の理由: {row.rejectionReason}</span>
                  )}
                </>
              ),
            },
            { label: "申請・修正した人", value: (row) => row.requestedBy?.name ?? "システム" },
            { label: "状態", value: (row) => <CorrectionBadge status={row.status} /> },
            { label: "操作", align: "action", value: (row) => <CorrectionDecision row={row} user={user} /> },
          ]}
        />
      )}
      {leaves.length > 0 && (
        <TableCard
          className="mt-4"
          title="休暇の申請"
          rows={leaves}
          rowKey={(row) => row.id}
          empty="休暇の申請はありません。"
          columns={[
            { label: "期間", value: leavePeriod },
            { label: "区分", value: (row) => LEAVE_TYPE_LABELS[row.type] },
            { label: "日数", align: "right", value: (row) => `${row.days}日` },
            {
              label: "理由",
              className: "min-w-48 whitespace-normal",
              value: (row) => row.rejectionReason || row.cancelReason || row.reason || "–",
            },
            { label: "承認した人", value: (row) => row.approvedBy?.name ?? "–" },
            { label: "状態", value: (row) => <LeaveBadge status={row.status} /> },
            { label: "操作", align: "action", value: (row) => <LeaveDecision row={row} user={user} /> },
          ]}
        />
      )}
    </>
  );
}

const minutesCell = (minutes: number) => (minutes > 0 ? formatMinutes(minutes) : null);
