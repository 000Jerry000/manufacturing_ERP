import { fromIsoDate, toIsoDate } from "@/lib/format";

const DAY = 24 * 60 * 60 * 1000;

export const addCalendarDays = (isoDate: string, days: number) =>
  toIsoDate(new Date(fromIsoDate(isoDate).getTime() + days * DAY));

/** from から to まで(両端を含む)の日付 */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}

export const weekdayOf = (isoDate: string) => fromIsoDate(isoDate).getUTCDay();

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
