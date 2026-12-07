import { Check, Pencil, RotateCcw, Send, Trash2, Undo2, X } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { DataTable } from "@/components/common/data-table";
import { Notice } from "@/components/common/notice";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  approveAttendanceAction,
  removeAttendanceAction,
  requestAttendanceApprovalAction,
  returnAttendanceAction,
  saveAttendanceAction,
  withdrawAttendanceAction,
} from "@/features/attendance/actions";
import { type AttendanceDayRow, clockTime, weekdayLabel } from "@/features/attendance/columns";
import { type MonthlyAttendance, calendarNames, workLogMinutesByDate } from "@/features/attendance/queries";
import {
  ATTENDANCE_MONTH_STATUS,
  ATTENDANCE_TYPE_LABELS,
  ATTENDANCE_TYPE_TONES,
} from "@/features/attendance/schema";
import type { CompanySettingInput } from "@/features/settings/schema";
import type { AttendanceMonthStatus } from "@/generated/prisma/enums";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDateTime, formatMinutes, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { weekdayOf } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";

export function AttendanceMonthBadge({ status }: { status: AttendanceMonthStatus }) {
  const { label, tone } = ATTENDANCE_MONTH_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/** 本人か、勤怠を管理する人だけが入力と申請を行える */
const canChange = (attendance: MonthlyAttendance, user: CurrentUser) =>
  user.employeeId === attendance.employee.id || user.permissions.has("attendance.edit");

export function AttendanceMonthActions({ attendance, user }: { attendance: MonthlyAttendance; user: CurrentUser }) {
  const { sheet, status, missingDates } = attendance;
  if (!sheet) return null;
  const target = { id: sheet.id, version: sheet.version };
  const isOwn = user.employeeId === attendance.employee.id;
  const canApprove =
    user.permissions.has("attendance.approve") && (user.isAdmin || (!isOwn && sheet.requestedById !== user.id));
  const hasRecords = attendance.days.some((day) => day.record);

  return (
    <>
      {status === "OPEN" && canChange(attendance, user) && missingDates.length === 0 && hasRecords && (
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
              description: "本人に理由を通知し、入力を直せるようにします。",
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
  const { sheet, status, totals, days, missingDates, employee } = attendance;
  const [names, workLogs] = await Promise.all([
    calendarNames(attendance.month),
    workLogMinutesByDate(employee.id, attendance.month),
  ]);
  const today = businessToday();
  const isEditable = status === "OPEN" && canChange(attendance, user);
  const pastMissing = missingDates.filter((date) => date < today);

  return (
    <>
      {status === "OPEN" && sheet?.rejectionReason && (
        <Notice tone="warning">入力中に戻されました。理由: {sheet.rejectionReason}</Notice>
      )}
      {status === "OPEN" && pastMissing.length > 0 && (
        <Notice>
          入力が終わっていない日が{pastMissing.length}日あります。すべての稼働日を入力すると、承認を申請できます。
        </Notice>
      )}
      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4 xl:grid-cols-8">
        {(
          [
            ["出勤", `${totals.workDays}日`],
            ["休暇", `${totals.leaveDays}日`],
            ["欠勤", `${totals.absenceDays}日`],
            ["遅刻", `${totals.lateCount}回`],
            ["勤務時間", formatMinutes(totals.workedMinutes)],
            ["残業", formatMinutes(totals.overtimeMinutes)],
            ["休日勤務", formatMinutes(totals.holidayMinutes)],
            ["深夜", formatMinutes(totals.lateNightMinutes)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 py-3">
          <CardTitle>日ごとの記録</CardTitle>
          <p className="text-xs text-muted-foreground">
            所定の勤務時間 {setting.workStartTime}〜{setting.workEndTime}(休憩 {setting.breakMinutes}分)
            {sheet?.approvedAt && ` / ${sheet.approvedBy?.name ?? "システム"}が ${formatDateTime(sheet.approvedAt)} に承認`}
          </p>
        </CardHeader>
        <DataTable
          rows={days}
          rowKey={(day) => day.date}
          empty="記録はありません。"
          rowClassName={(day) => cn(!day.isWorking && "bg-muted/40", day.date === today && "bg-accent/60")}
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
              label: "区分",
              value: (day) =>
                day.record ? (
                  <StatusBadge tone={ATTENDANCE_TYPE_TONES[day.record.type]}>
                    {ATTENDANCE_TYPE_LABELS[day.record.type]}
                  </StatusBadge>
                ) : day.isMissing && day.date < today ? (
                  <StatusBadge tone="warning">未入力</StatusBadge>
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
              value: (day) => (day.record?.clockOutAt ? formatMinutes(day.record.breakMinutes) : null),
            },
            { label: "勤務時間", align: "right", value: (day) => minutesCell(day.totals.workedMinutes) },
            { label: "残業", align: "right", value: (day) => minutesCell(day.totals.overtimeMinutes) },
            { label: "休日", align: "right", value: (day) => minutesCell(day.totals.holidayMinutes) },
            { label: "深夜", align: "right", value: (day) => minutesCell(day.totals.lateNightMinutes) },
            {
              label: "作業実績",
              align: "right",
              value: (day) => minutesCell(workLogs.get(day.date) ?? 0),
            },
            {
              label: "備考",
              className: "min-w-40 max-w-60 whitespace-normal",
              value: (day) => (
                <>
                  {day.totals.lateCount > 0 && <span className="mr-2 text-xs font-bold text-[#805600]">遅刻</span>}
                  {day.record?.notes}
                  {day.record?.isManual && <span className="ml-1 text-xs text-muted-foreground">(手入力)</span>}
                </>
              ),
            },
            isEditable && {
              label: "操作",
              align: "right",
              value: (day) =>
                day.isEmployed &&
                // 先の日付で登録できるのは休暇だけなので、休業日には出さない
                (day.date <= today || day.isWorking) && (
                  <span className="inline-flex gap-1">
                    {day.record && <RemoveDayButton day={day} employeeId={employee.id} />}
                    <EditDayButton day={day} employeeId={employee.id} setting={setting} isFuture={day.date > today} />
                  </span>
                ),
            },
          ]}
        />
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        残業は、稼働日に8時間を超えて働いた時間です。休業日の勤務は、すべて休日勤務に含めます。深夜は22時から翌5時までです。
      </p>
    </>
  );
}

const minutesCell = (minutes: number) => (minutes > 0 ? formatMinutes(minutes) : null);

const dayLabel = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;

function EditDayButton({ day, employeeId, setting, isFuture }: {
  day: AttendanceDayRow;
  employeeId: string;
  setting: CompanySettingInput;
  isFuture: boolean;
}) {
  const { record } = day;
  // まだ記録がない日は、所定の勤務時間を初期値にする
  const isNew = !record && !isFuture;
  const time = (value: Date | null | undefined, standard: string) => (value ? formatTime(value) : isNew ? standard : "");
  return (
    <ActionButton
      action={saveAttendanceAction}
      input={{
        employeeId,
        workDate: day.date,
        // 先の日付では時刻の欄を出さないため、空欄として送る
        ...(isFuture && { startTime: "", endTime: "", breakMinutes: "0" }),
      }}
      size="sm"
      variant={day.isMissing && !isFuture ? "outline" : "ghost"}
      success={`${dayLabel(day.date)}の勤怠を保存しました`}
      dialog={{
        title: `${dayLabel(day.date)}(${weekdayLabel(day.date)})の勤怠`,
        description: isFuture
          ? "休暇を前もって登録できます。半日有給の日は、当日に出勤と退勤を打刻してください。"
          : "休暇と欠勤では、時刻と休憩は使いません。退勤が出勤より早い時刻なら、翌日の退勤とみなします。",
        confirmLabel: "保存する",
        fields: [
          {
            name: "type",
            label: "区分",
            type: "select",
            required: true,
            defaultValue: record?.type ?? (isFuture ? "PAID_LEAVE" : "WORK"),
            options: optionsOf(ATTENDANCE_TYPE_LABELS).filter(
              ({ value }) => (day.isWorking || value === "WORK") && !(isFuture && value === "WORK"),
            ),
          },
          ...(isFuture
            ? []
            : ([
                { name: "startTime", label: "出勤", type: "time", defaultValue: time(record?.clockInAt, setting.workStartTime) },
                { name: "endTime", label: "退勤", type: "time", defaultValue: time(record?.clockOutAt, setting.workEndTime) },
                {
                  name: "breakMinutes",
                  label: "休憩",
                  type: "decimal",
                  suffix: "分",
                  defaultValue: String(record?.clockOutAt ? record.breakMinutes : setting.breakMinutes),
                },
              ] as const)),
          { name: "notes", label: "備考", defaultValue: record?.notes },
        ],
      }}
    >
      <Pencil />
      <span>
        <span className="sr-only">{dayLabel(day.date)}を</span>
        {record ? "修正" : "入力"}
      </span>
    </ActionButton>
  );
}

function RemoveDayButton({ day, employeeId }: { day: AttendanceDayRow; employeeId: string }) {
  return (
    <ActionButton
      action={removeAttendanceAction}
      input={{ employeeId, workDate: day.date }}
      size="icon-sm"
      variant="ghost"
      success={`${dayLabel(day.date)}の記録を消しました`}
      dialog={{
        title: `${dayLabel(day.date)}の記録を消しますか?`,
        description: "消した内容は、監査ログに残ります。",
        confirmLabel: "消す",
        destructive: true,
      }}
    >
      <Trash2 />
      <span className="sr-only">{dayLabel(day.date)}の記録を消す</span>
    </ActionButton>
  );
}
