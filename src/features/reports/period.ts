import { z } from "zod";
import { businessToday } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { addMonths, monthLabel } from "@/lib/work-calendar";

export const PERIODS = ["RECENT_12", "RECENT_6", "THIS_YEAR", "LAST_YEAR"] as const;
export type Period = (typeof PERIODS)[number];

export const periodParams = z.object({ period: listParams.choice(PERIODS, "RECENT_12") });

/** 集計する月の範囲(両端を含む)。進行中の月と期は、今日までの分になる */
export type MonthRange = { from: string; to: string };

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

export function rangeOf(period: Period, fiscalYearStartMonth: number, today = businessToday()): MonthRange {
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
  }
}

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
};

export const periodOptions = (fiscalYearStartMonth: number, today = businessToday()) =>
  PERIODS.map((value) => {
    const range = rangeOf(value, fiscalYearStartMonth, today);
    const isYear = value === "THIS_YEAR" || value === "LAST_YEAR";
    return { value, label: isYear ? `${PERIOD_LABELS[value]}(${rangeLabel(range)})` : PERIOD_LABELS[value] };
  });
