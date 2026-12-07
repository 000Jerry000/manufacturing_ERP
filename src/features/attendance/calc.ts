import type { AttendanceType } from "@/generated/prisma/enums";
import { startOfBusinessDay } from "@/lib/format";

/**
 * 勤務時間の計算。画面・承認・出力で同じ結果になるよう、ここだけで行う。
 * - 所定労働日は、8 時間を超えた分を残業とする
 * - 休業日に働いた時間は、すべて休日勤務とし、残業には含めない
 * - 深夜は 22 時から翌 5 時まで。休憩の時刻は記録しないため、深夜の時間からは差し引かない
 */

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
export const STANDARD_MINUTES = 8 * 60;
/** 勤務がこの時間を超えたら、打刻のときに所定の休憩を差し引く */
const BREAK_THRESHOLD_MINUTES = 6 * 60;

export type AttendanceDay = {
  type: AttendanceType;
  clockInAt: Date | null;
  clockOutAt: Date | null;
  breakMinutes: number;
};

export type DayConditions = {
  /** 「YYYY-MM-DD」 */
  date: string;
  isWorking: boolean;
  /** 始業時刻(HH:MM)。勤務時間が決まっていない社員では null */
  startTime: string | null;
};

export const EMPTY_TOTALS = {
  workDays: 0,
  leaveDays: 0,
  absenceDays: 0,
  lateCount: 0,
  workedMinutes: 0,
  overtimeMinutes: 0,
  holidayMinutes: 0,
  lateNightMinutes: 0,
};

export type AttendanceTotals = typeof EMPTY_TOTALS;

/** 時刻は分単位で扱う。秒は切り捨てる */
export const toMinute = (value: Date) => new Date(Math.floor(value.getTime() / MINUTE) * MINUTE);

const minutesBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / MINUTE);

/** 「HH:MM」(24 時以降は翌日)を、その日の時刻にする */
export function timeOn(date: string, time: string, nextDay = false): Date {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Date(
    startOfBusinessDay(date).getTime() + (hours * 60 + minutes + (nextDay ? DAY_MINUTES : 0)) * MINUTE,
  );
}

/** 打刻したときの休憩。長く働いた日だけ、所定の休憩を取ったものとする */
export const standardBreak = (clockInAt: Date, clockOutAt: Date, breakMinutes: number) =>
  minutesBetween(clockInAt, clockOutAt) > BREAK_THRESHOLD_MINUTES ? breakMinutes : 0;

/** 入力がそろっているか。勤務した日は、出勤と退勤の両方が必要 */
export const isComplete = (day: AttendanceDay) =>
  (day.type !== "WORK" && day.type !== "HALF_LEAVE") || (day.clockInAt !== null && day.clockOutAt !== null);

export function lateNightMinutes(date: string, clockInAt: Date, clockOutAt: Date): number {
  let total = 0;
  // 前日の 22 時から始まる深夜(0 時から 5 時に働いた分)と、翌日にかかる分も数える
  for (const offset of [-1, 0, 1]) {
    const start = startOfBusinessDay(date).getTime() + (offset * DAY_MINUTES + 22 * 60) * MINUTE;
    const end = start + 7 * 60 * MINUTE;
    total += Math.max(0, Math.min(end, clockOutAt.getTime()) - Math.max(start, clockInAt.getTime()));
  }
  return Math.floor(total / MINUTE);
}

export function dayTotals(day: AttendanceDay | null, conditions: DayConditions): AttendanceTotals {
  if (!day) return EMPTY_TOTALS;
  if (day.type === "PAID_LEAVE" || day.type === "SPECIAL_LEAVE") return { ...EMPTY_TOTALS, leaveDays: 1 };
  if (day.type === "ABSENCE") return { ...EMPTY_TOTALS, absenceDays: 1 };

  const leaveDays = day.type === "HALF_LEAVE" ? 0.5 : 0;
  if (!day.clockInAt) return { ...EMPTY_TOTALS, leaveDays };
  const isLate =
    day.type === "WORK" &&
    conditions.isWorking &&
    conditions.startTime !== null &&
    day.clockInAt > timeOn(conditions.date, conditions.startTime);
  const started = { ...EMPTY_TOTALS, workDays: 1 - leaveDays, leaveDays, lateCount: isLate ? 1 : 0 };
  if (!day.clockOutAt) return started;

  const workedMinutes = Math.max(0, minutesBetween(day.clockInAt, day.clockOutAt) - day.breakMinutes);
  return {
    ...started,
    workedMinutes,
    overtimeMinutes: conditions.isWorking ? Math.max(0, workedMinutes - STANDARD_MINUTES) : 0,
    holidayMinutes: conditions.isWorking ? 0 : workedMinutes,
    lateNightMinutes: Math.min(workedMinutes, lateNightMinutes(conditions.date, day.clockInAt, day.clockOutAt)),
  };
}

export function sumTotals(rows: AttendanceTotals[]): AttendanceTotals {
  const total = { ...EMPTY_TOTALS };
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof AttendanceTotals)[]) total[key] += row[key];
  }
  return total;
}
