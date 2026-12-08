import { fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";

const DAY = 24 * 60 * 60 * 1000;

export const addCalendarDays = (isoDate: string, days: number) =>
  toIsoDate(new Date(fromIsoDate(isoDate).getTime() + days * DAY));

/** from から to まで(両端を含む)の日付 */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}

/** 「YYYY-MM」の count か月後(負なら前) */
export function addMonths(month: string, count: number): string {
  const date = fromIsoDate(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return toIsoDate(date).slice(0, 7);
}

/** 「YYYY-MM」の初日と末日 */
export const monthRange = (month: string) => ({
  from: `${month}-01`,
  to: addCalendarDays(`${addMonths(month, 1)}-01`, -1),
});

/** 2026年12月 */
export const monthLabel = (month: string) => `${month.slice(0, 4)}年${Number(month.slice(5))}月`;

export const weekdayOf = (isoDate: string) => fromIsoDate(isoDate).getUTCDay();

/** 月・火・水… */
export const weekdayLabel = (isoDate: string) => "日月火水木金土"[weekdayOf(isoDate)]!;

/** 「HH:MM」を、その日(nextDay なら翌日)の時刻にする */
export function timeOn(isoDate: string, time: string, nextDay = false): Date {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Date(startOfBusinessDay(isoDate).getTime() + (hours * 60 + minutes) * 60_000 + (nextDay ? DAY : 0));
}

/** その日を含む週の月曜日 */
export const mondayOf = (isoDate: string) => addCalendarDays(isoDate, -((weekdayOf(isoDate) + 6) % 7));

/** 稼働日。土日を休みとし、登録した休業日と出勤日で補正する */
export class WorkCalendar {
  constructor(private readonly exceptions: ReadonlyMap<string, boolean> = new Map()) {}

  isWorking(isoDate: string): boolean {
    const exception = this.exceptions.get(isoDate);
    if (exception !== undefined) return exception;
    const weekday = weekdayOf(isoDate);
    return weekday !== 0 && weekday !== 6;
  }

  /** その日が休みなら、次(direction = 1)か前(-1)の稼働日にずらす */
  align(isoDate: string, direction: 1 | -1): string {
    let date = isoDate;
    // 誤って長期間を休業日にしても、無限に探し続けないようにする
    for (let i = 0; i < 366 && !this.isWorking(date); i++) date = addCalendarDays(date, direction);
    return date;
  }

  /** 稼働日で days 日後(負なら前)の日付 */
  shift(isoDate: string, days: number): string {
    const direction = days < 0 ? -1 : 1;
    let date = this.align(isoDate, direction);
    for (let i = 0; i < Math.abs(days); i++) date = this.align(addCalendarDays(date, direction), direction);
    return date;
  }
}
