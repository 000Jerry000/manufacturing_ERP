import type { AttendanceType } from "@/generated/prisma/enums";
import { type DaySchedule, periodOf } from "@/features/schedules/schedule";
import { startOfBusinessDay } from "@/lib/format";

/**
 * 勤務時間の計算。画面・承認・出力で同じ結果になるよう、ここだけで行う。
 * - 勤務する日は、設定した時間を超えた分を残業とする
 * - 休みの日に働いた時間は、すべて休日勤務とし、残業には含めない
 * - 遅刻と早退は、その日の勤務予定と比べる。半日の休暇を取った日は数えない
 * - 深夜は 22 時から翌 5 時まで。打刻した休憩は、深夜の時間からも差し引く
 */

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;

export type AttendanceDay = {
  type: AttendanceType;
  clockInAt: Date | null;
  clockOutAt: Date | null;
  breakMinutes: number;
  /** 打刻した休憩 */
  breaks?: { startedAt: Date; endedAt: Date | null }[];
};

export type DayConditions = {
  /** 「YYYY-MM-DD」 */
  date: string;
  schedule: Pick<DaySchedule, "isWorking" | "hours">;
  /** 1 日の勤務がこの時間(分)を超えたら、残業とする */
  overtimeAfterMinutes: number;
};

export const EMPTY_TOTALS = {
  workDays: 0,
  leaveDays: 0,
  absenceDays: 0,
  lateCount: 0,
  lateMinutes: 0,
  earlyCount: 0,
  earlyMinutes: 0,
  workedMinutes: 0,
  overtimeMinutes: 0,
  holidayMinutes: 0,
  lateNightMinutes: 0,
};

export type AttendanceTotals = typeof EMPTY_TOTALS;

/** 時刻は分単位で扱う。秒は切り捨てる */
export const toMinute = (value: Date) => new Date(Math.floor(value.getTime() / MINUTE) * MINUTE);

export const minutesBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / MINUTE);

/** 打刻した休憩の合計(分)。終わりを打刻していない休憩は含めない */
export const punchedBreakMinutes = (breaks: { startedAt: Date; endedAt: Date | null }[]) =>
  breaks.reduce((total, row) => total + (row.endedAt ? minutesBetween(row.startedAt, row.endedAt) : 0), 0);

/** 休憩を打刻しなかった日の休憩。長く働いた日だけ、所定の休憩を取ったものとする */
export const standardBreak = (
  clockInAt: Date,
  clockOutAt: Date,
  rule: { breakMinutes: number; breakAfterMinutes: number },
) => (minutesBetween(clockInAt, clockOutAt) > rule.breakAfterMinutes ? rule.breakMinutes : 0);

/** 入力がそろっているか。勤務した日は、出勤と退勤の両方が必要 */
export const isComplete = (day: AttendanceDay) =>
  (day.type !== "WORK" && day.type !== "HALF_LEAVE") || (day.clockInAt !== null && day.clockOutAt !== null);

export function lateNightMinutes(date: string, from: Date, to: Date): number {
  let total = 0;
  // 前日の 22 時から始まる深夜(0 時から 5 時に働いた分)と、翌日にかかる分も数える
  for (const offset of [-1, 0, 1]) {
    const start = startOfBusinessDay(date).getTime() + (offset * DAY_MINUTES + 22 * 60) * MINUTE;
    const end = start + 7 * 60 * MINUTE;
    total += Math.max(0, Math.min(end, to.getTime()) - Math.max(start, from.getTime()));
  }
  return Math.floor(total / MINUTE);
}

export function dayTotals(day: AttendanceDay | null, conditions: DayConditions): AttendanceTotals {
  if (!day) return EMPTY_TOTALS;
  if (day.type === "PAID_LEAVE" || day.type === "SPECIAL_LEAVE") return { ...EMPTY_TOTALS, leaveDays: 1 };
  if (day.type === "ABSENCE") return { ...EMPTY_TOTALS, absenceDays: 1 };

  const { date, schedule, overtimeAfterMinutes } = conditions;
  const { clockInAt, clockOutAt } = day;
  const leaveDays = day.type === "HALF_LEAVE" ? 0.5 : 0;
  if (!clockInAt) return { ...EMPTY_TOTALS, leaveDays };
  const period = day.type === "WORK" && schedule.hours ? periodOf(date, schedule.hours) : null;
  const lateMinutes = period ? Math.max(0, minutesBetween(period.start, clockInAt)) : 0;
  const started = { ...EMPTY_TOTALS, workDays: 1 - leaveDays, leaveDays, lateCount: lateMinutes > 0 ? 1 : 0, lateMinutes };
  if (!clockOutAt) return started;

  const workedMinutes = Math.max(0, minutesBetween(clockInAt, clockOutAt) - day.breakMinutes);
  const earlyMinutes = period ? Math.max(0, minutesBetween(clockOutAt, period.end)) : 0;
  const nightBreaks = (day.breaks ?? []).reduce(
    (total, row) => total + (row.endedAt ? lateNightMinutes(date, row.startedAt, row.endedAt) : 0),
    0,
  );
  return {
    ...started,
    earlyCount: earlyMinutes > 0 ? 1 : 0,
    earlyMinutes,
    workedMinutes,
    overtimeMinutes: schedule.isWorking ? Math.max(0, workedMinutes - overtimeAfterMinutes) : 0,
    holidayMinutes: schedule.isWorking ? 0 : workedMinutes,
    lateNightMinutes: Math.min(workedMinutes, Math.max(0, lateNightMinutes(date, clockInAt, clockOutAt) - nightBreaks)),
  };
}

export function sumTotals(rows: AttendanceTotals[]): AttendanceTotals {
  const total = { ...EMPTY_TOTALS };
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof AttendanceTotals)[]) total[key] += row[key];
  }
  return total;
}

// ---- 工数と勤怠の照合 ----------------------------------------

export const WORK_TIME_ISSUES = {
  NO_RECORD: "勤怠の記録なし",
  NO_CLOCK_OUT: "退勤の記録なし",
  DAY_OFF: "休暇・欠勤の日の作業",
  OUTSIDE: "出勤から退勤までの外の作業",
  OVER: "工数が勤務時間を超える",
} as const;

export type WorkTimeIssue = keyof typeof WORK_TIME_ISSUES;

/** 1 日の照合。勤怠の時刻は分単位で残しているため、実績の時刻も分に切り捨てて比べる */
export function reconcileDay(
  log: { minutes: number; first: Date | null; last: Date | null },
  record: { type: AttendanceType; clockInAt: Date | null; clockOutAt: Date | null; breakMinutes: number } | null,
  { date, today }: { date: string; today: string },
): { attendedMinutes: number | null; issues: WorkTimeIssue[] } {
  const hasTimes = record?.type === "WORK" || record?.type === "HALF_LEAVE";
  if (!record || (hasTimes && !record.clockInAt)) return { attendedMinutes: null, issues: ["NO_RECORD"] };
  if (!hasTimes) return { attendedMinutes: 0, issues: ["DAY_OFF"] };
  const issues: WorkTimeIssue[] = [];
  const { clockInAt, clockOutAt } = record;
  const outside =
    (log.first && toMinute(log.first) < clockInAt!) || (clockOutAt && log.last && toMinute(log.last) > clockOutAt);
  if (outside) issues.push("OUTSIDE");
  if (!clockOutAt) {
    // 今日は、まだ働いている
    if (date < today) issues.push("NO_CLOCK_OUT");
    return { attendedMinutes: null, issues };
  }
  const attendedMinutes = Math.max(0, minutesBetween(clockInAt!, clockOutAt) - record.breakMinutes);
  if (log.minutes > attendedMinutes) issues.push("OVER");
  return { attendedMinutes, issues };
}
