import type { AttendanceDay, AttendanceTotals } from "@/features/attendance/calc";
import type { CorrectionRow, DailyAttendanceRow, MonthlyAttendance } from "@/features/attendance/queries";
import { ATTENDANCE_MONTH_STATUS, ATTENDANCE_TYPE_LABELS, CORRECTION_STATUS } from "@/features/attendance/schema";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import { hoursText } from "@/features/schedules/schedule";
import type { Column } from "@/lib/audit";
import { businessToday, formatDate, formatDateTime, formatMinutes, formatTime, toIsoDate } from "@/lib/format";
import { monthLabel, weekdayLabel } from "@/lib/work-calendar";

/** 退勤が翌日になった場合は「翌 1:30」のように示す */
export const clockTime = (workDate: string, at: Date | null) =>
  at ? `${businessToday(at) > workDate ? "翌" : ""}${formatTime(at)}` : "";

type DayContent = Omit<AttendanceDay, "type"> & { type: AttendanceDay["type"] | null; workDate: Date };

/** 「出勤 8:30〜17:30(休憩60分)」。記録がなければ「記録なし」 */
export function dayText({ type, workDate, clockInAt, clockOutAt, breakMinutes }: DayContent): string {
  if (!type) return "記録なし";
  if (!clockInAt) return ATTENDANCE_TYPE_LABELS[type];
  const date = toIsoDate(workDate);
  const label = type === "WORK" ? "" : `${ATTENDANCE_TYPE_LABELS[type]} `;
  return `${label}${clockTime(date, clockInAt)}〜${clockTime(date, clockOutAt)}${clockOutAt ? `(休憩${breakMinutes}分)` : ""}`;
}

/** 監査ログに残す、1 日分の内容 */
export const recordColumns: readonly Column<AttendanceDay & { workDate: Date; notes: string }>[] = [
  ["区分", (row) => ATTENDANCE_TYPE_LABELS[row.type]],
  ["出勤", (row) => clockTime(toIsoDate(row.workDate), row.clockInAt)],
  ["退勤", (row) => clockTime(toIsoDate(row.workDate), row.clockOutAt)],
  ["休憩", (row) => (row.clockOutAt ? `${row.breakMinutes}分` : "")],
  ["備考", (row) => row.notes],
];

/** 時間は、給与の計算に使いやすいよう時間単位の小数ではなく「時:分」で出力する */
const totalColumns = <Row>(totalsOf: (row: Row) => AttendanceTotals): readonly Column<Row>[] => [
  ["勤務時間", (row) => formatMinutes(totalsOf(row).workedMinutes)],
  ["残業時間", (row) => formatMinutes(totalsOf(row).overtimeMinutes)],
  ["休日勤務", (row) => formatMinutes(totalsOf(row).holidayMinutes)],
  ["深夜時間", (row) => formatMinutes(totalsOf(row).lateNightMinutes)],
  ["遅刻の時間", (row) => formatMinutes(totalsOf(row).lateMinutes)],
  ["早退の時間", (row) => formatMinutes(totalsOf(row).earlyMinutes)],
];

export const ATTENDANCE_MONTH_COLUMNS: readonly Column<MonthlyAttendance>[] = [
  ["対象月", (row) => monthLabel(row.month)],
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ["雇用形態", (row) => EMPLOYMENT_TYPE_LABELS[row.employee.employmentType]],
  ["予定の勤務時間", (row) => formatMinutes(row.plannedMinutes)],
  ["出勤日数", (row) => String(row.totals.workDays), "number"],
  ["休暇日数", (row) => String(row.totals.leaveDays), "number"],
  ["欠勤日数", (row) => String(row.totals.absenceDays), "number"],
  ["遅刻回数", (row) => String(row.totals.lateCount), "number"],
  ["早退回数", (row) => String(row.totals.earlyCount), "number"],
  ...totalColumns<MonthlyAttendance>((row) => row.totals),
  ["状態", (row) => ATTENDANCE_MONTH_STATUS[row.status].label],
];

export type AttendanceDayRow = MonthlyAttendance["days"][number];

type Day = Pick<AttendanceDayRow, "date" | "schedule" | "record" | "totals">;

const breakText = ({ date, record }: Day) =>
  (record?.breaks ?? []).map((row) => `${clockTime(date, row.startedAt)}〜${clockTime(date, row.endedAt)}`).join("、");

const dayColumns = <Row extends Day>(): readonly Column<Row>[] => [
  ["予定", ({ schedule }) => (schedule.isWorking ? (schedule.hours ? hoursText(schedule.hours) : "時間の定めなし") : "休み")],
  ["区分", (row) => (row.record ? ATTENDANCE_TYPE_LABELS[row.record.type] : "")],
  ["出勤", (row) => clockTime(row.date, row.record?.clockInAt ?? null)],
  ["退勤", (row) => clockTime(row.date, row.record?.clockOutAt ?? null)],
  ["休憩(分)", (row) => (row.record?.clockOutAt ? String(row.record.breakMinutes) : ""), "number"],
  ["打刻した休憩", breakText],
  ...totalColumns<Row>((row) => row.totals),
  ["備考", (row) => row.record?.notes ?? ""],
];

export const ATTENDANCE_DAY_COLUMNS: readonly Column<AttendanceDayRow>[] = [
  ["日付", (row) => row.date.replaceAll("-", "/")],
  ["曜日", (row) => weekdayLabel(row.date)],
  ...dayColumns<AttendanceDayRow>(),
];

export const DAILY_COLUMNS: readonly Column<DailyAttendanceRow>[] = [
  ["日付", (row) => row.date.replaceAll("-", "/")],
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ...dayColumns<DailyAttendanceRow>(),
];

const beforeOf = (row: CorrectionRow): DayContent => ({
  type: row.beforeType,
  workDate: row.workDate,
  clockInAt: row.beforeClockInAt,
  clockOutAt: row.beforeClockOutAt,
  breakMinutes: row.beforeBreakMinutes,
});

export const correctionBefore = (row: CorrectionRow) => dayText(beforeOf(row));
export const correctionAfter = (row: CorrectionRow) => (row.type ? dayText(row) : "記録を消す");

export const CORRECTION_COLUMNS: readonly Column<CorrectionRow>[] = [
  ["対象の日", (row) => formatDate(row.workDate)],
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ["修正前", correctionBefore],
  ["修正後", correctionAfter],
  ["理由", (row) => row.reason],
  ["状態", (row) => CORRECTION_STATUS[row.status].label],
  ["申請・修正した人", (row) => row.requestedBy?.name ?? "システム"],
  ["申請・修正した日時", (row) => formatDateTime(row.createdAt)],
  ["承認・却下した人", (row) => row.decidedBy?.name ?? ""],
  ["承認・却下した日時", (row) => (row.decidedAt ? formatDateTime(row.decidedAt) : "")],
  ["却下の理由", (row) => row.rejectionReason],
];
