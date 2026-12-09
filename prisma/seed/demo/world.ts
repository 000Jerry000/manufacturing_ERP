import { loadCalendar } from "@/features/calendar/service";
import { startOfBusinessDay } from "@/lib/format";
import { type WorkCalendar, addCalendarDays, datesBetween, timeOn } from "@/lib/work-calendar";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { contextFor } from "../actors";
import { idsByCode } from "../helpers";
import { clockText } from "./shift";

/** デモの履歴で業務を行う利用者。実際の運用と同じように、申請と承認は別の人が行う */
const ACCOUNTS = ["sales", "management", "production", "worker", "purchasing", "warehouse", "accounting", "hr"] as const;
export type Account = (typeof ACCOUNTS)[number];

/** 何度作り直しても同じ内容になるよう、種を固定した乱数を使う */
export function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    chance: (probability: number) => next() < probability,
    between: (min: number, max: number) => min + next() * (max - min),
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(rows: readonly T[]): T => rows[Math.floor(next() * rows.length)]!,
  };
}

export type World = Awaited<ReturnType<typeof createWorld>>;

/** today の前日までの履歴を作るための準備。今日の分は、デモで操作できるように空けておく */
export async function createWorld(opening: string, today: string) {
  const calendar: WorkCalendar = await loadCalendar(db);
  const contexts = {} as Record<Account, ServiceContext>;
  for (const account of ACCOUNTS) contexts[account] = await contextFor(account);
  const [employees, warehouses, defectCategories] = await Promise.all([
    db.employee.findMany(),
    db.warehouse.findMany(),
    db.defectCategory.findMany(),
  ]);
  const dates = datesBetween(opening, addCalendarDays(today, -1)).filter((date) => calendar.isWorking(date));
  return {
    today,
    calendar,
    contexts,
    random: createRandom(41),
    /** 開始日から昨日までの稼働日 */
    dates,
    employees: new Map(employees.map((row) => [row.code, row])),
    /** 不良の分類の ID */
    defectId: idsByCode(defectCategories),
    warehouseId: (type: "MATERIAL" | "PRODUCT") => warehouses.find((row) => row.defaultItemType === type)!.id,
  };
}

/** 再現する 1 日。操作するたびに、時刻を少しずつ進める */
export class Day {
  private minute = 8 * 60 + 40;

  constructor(
    readonly world: World,
    readonly date: string,
  ) {}

  /** 今日の何稼働日前か。最後の日が 1 になる */
  get daysAgo() {
    return this.world.dates.length - this.world.dates.indexOf(this.date);
  }

  shift(days: number) {
    return this.world.calendar.shift(this.date, days);
  }

  as(account: Account): ServiceContext {
    this.minute = Math.min(this.minute + this.world.random.int(2, 6), 17 * 60 + 25);
    return this.at(account, this.minute);
  }

  /** 時刻(0 時からの分)を決めて操作する */
  at(account: Account, minute: number): ServiceContext {
    return { ...this.world.contexts[account], now: timeOn(this.date, clockText(minute)) };
  }

  /** この日の何分か。前の日までの日時は 0 にする */
  minuteOf(value: Date | null | undefined) {
    return value ? Math.max(0, Math.ceil((value.getTime() - startOfBusinessDay(this.date).getTime()) / 60_000)) : 0;
  }
}
