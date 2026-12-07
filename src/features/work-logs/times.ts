import { timeOn } from "@/features/attendance/calc";
import { businessToday, formatTime } from "@/lib/format";

/** 作業時間の計算。画面での表示と、登録のときの計算に使う */

const MINUTE = 60_000;
/** 1 回の作業として記録できる上限(分)。終了の押し忘れや、入力の誤りを見つけるため */
export const MAX_WORK_MINUTES = 16 * 60;

type TimesInput = { workDate: string; startTime: string; endTime: string; breakMinutes: number };

/** 入力した時刻を、開始と終了の日時にする。終了が開始以前の時刻なら、翌日まで作業したものとする */
export function workTimesOf({ workDate, startTime, endTime, breakMinutes }: TimesInput) {
  const startedAt = timeOn(workDate, startTime);
  const endedAt = timeOn(workDate, endTime, endTime <= startTime);
  const elapsed = (endedAt.getTime() - startedAt.getTime()) / MINUTE;
  return { startedAt, endedAt, elapsed, minutes: elapsed - breakMinutes };
}

/** 「8:30〜12:00」。時刻の記録がないものは空文字 */
export function periodText(log: { workDate: Date; startedAt: Date | null; endedAt: Date | null }): string {
  if (!log.startedAt) return "";
  const isNextDay = log.endedAt && businessToday(log.endedAt) > businessToday(log.startedAt);
  return `${formatTime(log.startedAt)}〜${log.endedAt ? `${isNextDay ? "翌" : ""}${formatTime(log.endedAt)}` : ""}`;
}
