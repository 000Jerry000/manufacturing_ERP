import type { WorkCalendar } from "@/lib/work-calendar";

/** 今日を含む、直近の days 稼働日の初日。今日が休業日なら、その前の稼働日から数える */
export const periodStart = (today: string, days: number, calendar: WorkCalendar) => calendar.shift(today, -(days - 1));

/** 日ごとの数を、期間の初めからの累計にする */
export function accumulate<T extends { planned: number; actual: number }>(rows: T[]): T[] {
  let planned = 0;
  let actual = 0;
  return rows.map((row) => {
    planned += row.planned;
    actual += row.actual;
    return { ...row, planned, actual };
  });
}

/** 計画に対する実績の割合(%)。計画がなければ null */
export const achievement = (planned: number, actual: number) =>
  planned > 0 ? Math.round((actual / planned) * 100) : null;
