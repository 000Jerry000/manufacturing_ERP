import { z } from "zod";
import { businessToday } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { addMonths, monthLabel, monthRange } from "@/lib/work-calendar";

export const PERIODS = ["RECENT_12", "RECENT_6", "THIS_YEAR", "LAST_YEAR", "CUSTOM"] as const;
export type Period = (typeof PERIODS)[number];

const monthParam = z.preprocess(
  (value) => (Array.isArray(value) ? value[0] : value),
  z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).catch("").default(""),
);

/** from と to は、期間を月で指定したとき(CUSTOM)だけ使う */
export const periodParams = z.object({
  period: listParams.choice(PERIODS, "RECENT_12"),
  from: monthParam,
  to: monthParam,
});
export type PeriodParams = z.output<typeof periodParams>;

/** 集計する月の範囲(両端を含む)。進行中の月と期は、今日までの分になる */
export type MonthRange = { from: string; to: string };

/** 一度に集計できる月数 */
export const MAX_MONTHS = 36;

/** その月を含む会計年度の、最初の月 */
export function fiscalYearStart(month: string, startMonth: number): string {
  const year = Number(month.slice(0, 4)) - (Number(month.slice(5)) < startMonth ? 1 : 0);
  return `${year}-${String(startMonth).padStart(2, "0")}`;
}

/** year 年度の、最初の月から最後の月まで */
export function yearRange(year: number, startMonth: number): MonthRange {
  const from = `${year}-${String(startMonth).padStart(2, "0")}`;
  return { from, to: addMonths(from, 11) };
}

/** 指定した月の範囲。先の月は含めず、長すぎるときは新しいほうを残す。前後が逆なら入れ替える */
function customRange({ from, to }: Pick<PeriodParams, "from" | "to">, current: string): MonthRange {
  const [first, last] = [from || to || current, to || current].toSorted() as [string, string];
  const end = last > current ? current : last;
  const limit = addMonths(end, 1 - MAX_MONTHS);
  return { from: first > end ? end : first < limit ? limit : first, to: end };
}

export function rangeOf(
  { period, from = "", to = "" }: Pick<PeriodParams, "period"> & Partial<PeriodParams>,
  fiscalYearStartMonth: number,
  today = businessToday(),
): MonthRange {
  const month = today.slice(0, 7);
  const start = fiscalYearStart(month, fiscalYearStartMonth);
  switch (period) {
    case "RECENT_12":
      return { from: addMonths(month, -11), to: month };
    case "RECENT_6":
      return { from: addMonths(month, -5), to: month };
    case "THIS_YEAR":
      return { from: start, to: month };
    case "LAST_YEAR":
      return { from: addMonths(start, -12), to: addMonths(start, -1) };
    case "CUSTOM":
      return customRange({ from, to }, month);
  }
}

/** 同じ期間を指定する URL パラメーター */
/** 残高を集計する基準日。期間の最後の月の末日で、今月なら今日 */
export const asOfDate = ({ to }: Pick<MonthRange, "to">, today = businessToday()) =>
  to >= today.slice(0, 7) ? today : monthRange(to).to;

/** 基準の月の選択肢。今月は今日、過去の月は月末の残高を表す */
export const asOfOptions = (today = businessToday()) =>
  monthOptions(today).map((option, index) => ({
    value: option.value,
    label: index === 0 ? `${option.label}(今日)` : `${option.label}末`,
  }));

export const periodCondition = ({ period, range }: { period: Period; range: MonthRange }): Record<string, string> =>
  period === "CUSTOM" ? { period, ...range } : { period };

export const periodQuery = (context: { period: Period; range: MonthRange }) =>
  new URLSearchParams(periodCondition(context)).toString();

export function monthsBetween({ from, to }: MonthRange): string[] {
  const months: string[] = [];
  for (let month = from; month <= to; month = addMonths(month, 1)) months.push(month);
  return months;
}

export const rangeLabel = ({ from, to }: MonthRange) =>
  from === to ? monthLabel(from) : `${monthLabel(from)}〜${monthLabel(to)}`;

const PERIOD_LABELS: Record<Period, string> = {
  RECENT_12: "直近12か月",
  RECENT_6: "直近6か月",
  THIS_YEAR: "今期",
  LAST_YEAR: "前期",
  CUSTOM: "月を指定",
};

/** 期間として選べる月。新しい順 */
export const monthOptions = (today = businessToday()) =>
  Array.from({ length: MAX_MONTHS }, (_, index) => addMonths(today.slice(0, 7), -index)).map((value) => ({
    value,
    label: monthLabel(value),
  }));

export const periodOptions = (fiscalYearStartMonth: number, today = businessToday()) =>
  PERIODS.map((value) => {
    const range = rangeOf({ period: value }, fiscalYearStartMonth, today);
    const isYear = value === "THIS_YEAR" || value === "LAST_YEAR";
    return { value, label: isYear ? `${PERIOD_LABELS[value]}(${rangeLabel(range)})` : PERIOD_LABELS[value] };
  });
