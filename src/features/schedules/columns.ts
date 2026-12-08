import { ATTENDANCE_TYPE_LABELS } from "@/features/attendance/schema";
import type { ScheduleDayRow, WorkPatternRow } from "@/features/schedules/queries";
import { scheduledMinutes } from "@/features/schedules/schedule";
import type { Column } from "@/lib/audit";
import { formatMinutes } from "@/lib/format";
import { weekdayLabel } from "@/lib/work-calendar";

type Pattern = Pick<WorkPatternRow, "code" | "name" | "startTime" | "endTime" | "breakMinutes" | "sortOrder">;

export const PATTERN_COLUMNS: readonly Column<Pattern>[] = [
  ["コード", (row) => row.code],
  ["名前", (row) => row.name],
  ["始業", (row) => row.startTime],
  ["終業", (row) => `${row.endTime <= row.startTime ? "翌" : ""}${row.endTime}`],
  ["休憩(分)", (row) => String(row.breakMinutes), "number"],
  ["表示順", (row) => String(row.sortOrder), "number"],
];

export const SCHEDULE_COLUMNS: readonly Column<ScheduleDayRow>[] = [
  ["日付", ({ day }) => day.date.replaceAll("-", "/")],
  ["曜日", ({ day }) => weekdayLabel(day.date)],
  ["社員番号", ({ employee }) => employee.code],
  ["氏名", ({ employee }) => employee.name],
  ["部署", ({ employee }) => employee.department.name],
  ["予定", ({ day }) => (day.isWorking ? (day.hours ? "勤務" : "時間の定めなし") : "休み")],
  ["勤務パターン", ({ day }) => day.patternName],
  ["始業", ({ day }) => day.hours?.startTime ?? ""],
  ["終業", ({ day }) => (day.hours ? `${day.hours.endTime <= day.hours.startTime ? "翌" : ""}${day.hours.endTime}` : "")],
  ["休憩(分)", ({ day }) => day.hours?.breakMinutes.toString() ?? "", "number"],
  ["所定の勤務時間", ({ day }) => (day.hours ? formatMinutes(scheduledMinutes(day.hours)) : "")],
  ["休暇", ({ day }) => (day.leave ? ATTENDANCE_TYPE_LABELS[day.leave] : "")],
  ["備考", ({ day }) => day.notes],
];
