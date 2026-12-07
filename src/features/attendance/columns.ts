import type { AttendanceDay, AttendanceTotals } from "@/features/attendance/calc";
import type { MonthlyAttendance } from "@/features/attendance/queries";
import { ATTENDANCE_MONTH_STATUS, ATTENDANCE_TYPE_LABELS } from "@/features/attendance/schema";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatMinutes, formatTime, toIsoDate } from "@/lib/format";
import { monthLabel, weekdayOf } from "@/lib/work-calendar";

/** 退勤が翌日になった場合は「翌 1:30」のように示す */
export const clockTime = (workDate: string, at: Date | null) =>
  at ? `${businessToday(at) > workDate ? "翌" : ""}${formatTime(at)}` : "";

export const weekdayLabel = (isoDate: string) => "日月火水木金土"[weekdayOf(isoDate)]!;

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
];

export const ATTENDANCE_MONTH_COLUMNS: readonly Column<MonthlyAttendance>[] = [
  ["対象月", (row) => monthLabel(row.month)],
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ["雇用形態", (row) => EMPLOYMENT_TYPE_LABELS[row.employee.employmentType]],
  ["出勤日数", (row) => String(row.totals.workDays), "number"],
  ["休暇日数", (row) => String(row.totals.leaveDays), "number"],
  ["欠勤日数", (row) => String(row.totals.absenceDays), "number"],
  ["遅刻回数", (row) => String(row.totals.lateCount), "number"],
  ...totalColumns<MonthlyAttendance>((row) => row.totals),
  ["状態", (row) => ATTENDANCE_MONTH_STATUS[row.status].label],
];

export type AttendanceDayRow = MonthlyAttendance["days"][number];

export const ATTENDANCE_DAY_COLUMNS: readonly Column<AttendanceDayRow>[] = [
  ["日付", (row) => row.date.replaceAll("-", "/")],
  ["曜日", (row) => weekdayLabel(row.date)],
  ["稼働日", (row) => (row.isWorking ? "稼働日" : "休業日")],
  ["区分", (row) => (row.record ? ATTENDANCE_TYPE_LABELS[row.record.type] : "")],
  ["出勤", (row) => clockTime(row.date, row.record?.clockInAt ?? null)],
  ["退勤", (row) => clockTime(row.date, row.record?.clockOutAt ?? null)],
  ["休憩(分)", (row) => (row.record?.clockOutAt ? String(row.record.breakMinutes) : ""), "number"],
  ...totalColumns<AttendanceDayRow>((row) => row.totals),
  ["備考", (row) => row.record?.notes ?? ""],
];
