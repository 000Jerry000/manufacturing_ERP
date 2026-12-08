import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Column } from "@/lib/audit";
import { businessToday, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { addCalendarDays, addMonths, mondayOf, monthLabel, weekdayLabel } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 作業時間の集計。呼び出し側で workLogs.view か costs.view を確認してから使うこと。労務費の表示には canViewLaborCost も必要。
 * 取り消した実績と、作業中の実績は含めない。
 */

type Numeric = Prisma.Decimal | null;

export const SUMMARY_UNITS = { DAY: "日ごと", WEEK: "週ごと", MONTH: "月ごと" } as const;
export type SummaryUnit = keyof typeof SUMMARY_UNITS;

export const WORK_GROUPS = {
  EMPLOYEE: "社員",
  DEPARTMENT: "部署",
  PRODUCT: "製品",
  PROCESS: "工程",
  ORDER: "製造指示",
} as const;
export type WorkGroup = keyof typeof WORK_GROUPS;

const keysOf = <K extends string>(labels: Record<K, string>) => Object.keys(labels) as [K, ...K[]];

export const summarySchema = z.object({
  unit: listParams.choice(keysOf(SUMMARY_UNITS), "DAY"),
  group: listParams.choice(keysOf(WORK_GROUPS), "EMPLOYEE"),
  department: listParams.id,
  from: listParams.date,
  to: listParams.date,
});

export type SummaryParams = z.output<typeof summarySchema>;

/** 一度に集計できる区切りの数。長い期間は、週ごとや月ごとで見る */
const MAX_BUCKETS = 62;

/** 期間の指定がなければ、日ごとは今月、週ごとは 8 週間、月ごとは 6 か月を集計する */
export function summaryRange({ unit, from, to }: Pick<SummaryParams, "unit" | "from" | "to">, today = businessToday()) {
  const end = to || today;
  const defaults = {
    DAY: `${end.slice(0, 7)}-01`,
    WEEK: addCalendarDays(mondayOf(end), -49),
    MONTH: `${addMonths(end.slice(0, 7), -5)}-01`,
  };
  const start = from && from <= end ? from : defaults[unit];
  // 区切りが多すぎるときは、新しいほうを残す
  const limits = {
    DAY: addCalendarDays(end, 1 - MAX_BUCKETS),
    WEEK: addCalendarDays(mondayOf(end), -7 * (MAX_BUCKETS - 1)),
    MONTH: `${addMonths(end.slice(0, 7), 1 - MAX_BUCKETS)}-01`,
  };
  return { from: start < limits[unit] ? limits[unit] : start, to: end };
}

/** その日を含む区切りの、最初の日 */
const bucketOf = (unit: SummaryUnit, date: string) =>
  unit === "DAY" ? date : unit === "WEEK" ? mondayOf(date) : `${date.slice(0, 7)}-01`;

function bucketsBetween(unit: SummaryUnit, { from, to }: { from: string; to: string }): string[] {
  const buckets: string[] = [];
  for (
    let date = bucketOf(unit, from);
    date <= to;
    date = unit === "MONTH" ? `${addMonths(date.slice(0, 7), 1)}-01` : addCalendarDays(date, unit === "WEEK" ? 7 : 1)
  ) {
    buckets.push(date);
  }
  return buckets;
}

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

export const bucketLabel = (unit: SummaryUnit, date: string) =>
  unit === "DAY"
    ? `${date.replaceAll("-", "/")}(${weekdayLabel(date)})`
    : unit === "WEEK"
      ? `${date.replaceAll("-", "/")}〜${short(addCalendarDays(date, 6))}`
      : monthLabel(date.slice(0, 7));

export const bucketTick = (unit: SummaryUnit, date: string) =>
  unit === "MONTH" ? `${Number(date.slice(5, 7))}月` : short(date);

type Totals = {
  logs: number;
  minutes: number;
  overtime: number;
  standard: Decimal;
  /** 手直しにかかった時間 */
  rework: number;
  good: Decimal;
  defect: Decimal;
  labor: Decimal;
};

type TotalsRow = {
  logs: number;
  minutes: number;
  overtime: number;
  standard: Numeric;
  rework: number;
  good: Numeric;
  defect: Numeric;
  labor: Numeric;
};

const TOTALS = Prisma.sql`COUNT(*)::int AS logs, SUM(w.minutes)::int AS minutes, SUM(w.overtime_minutes)::int AS overtime,
  SUM(w.standard_minutes) AS standard, COALESCE(SUM(w.minutes) FILTER (WHERE w.work_type = 'REWORK'), 0)::int AS rework,
  SUM(w.good_quantity) AS good, SUM(w.defect_quantity) AS defect, SUM(w.labor_cost) AS labor`;

const toTotals = (row: TotalsRow | undefined): Totals => ({
  logs: row?.logs ?? 0,
  minutes: row?.minutes ?? 0,
  overtime: row?.overtime ?? 0,
  standard: toDecimal(row?.standard ?? 0),
  rework: row?.rework ?? 0,
  good: toDecimal(row?.good ?? 0),
  defect: toDecimal(row?.defect ?? 0),
  labor: toDecimal(row?.labor ?? 0),
});

export const addTotals = (rows: Totals[]): Totals => ({
  logs: rows.reduce((total, row) => total + row.logs, 0),
  minutes: rows.reduce((total, row) => total + row.minutes, 0),
  overtime: rows.reduce((total, row) => total + row.overtime, 0),
  standard: sum(rows.map((row) => row.standard)),
  rework: rows.reduce((total, row) => total + row.rework, 0),
  good: sum(rows.map((row) => row.good)),
  defect: sum(rows.map((row) => row.defect)),
  labor: sum(rows.map((row) => row.labor)),
});

type Filter = { from: string; to: string; department?: string };

const whereOf = ({ from, to, department = "ALL" }: Filter) => Prisma.sql`
  w.cancelled_at IS NULL AND w.minutes IS NOT NULL
  AND w.work_date BETWEEN ${fromIsoDate(from)}::date AND ${fromIsoDate(to)}::date
  ${department === "ALL" ? Prisma.empty : Prisma.sql`AND w.department_id = ${department}::uuid`}`;

const BUCKETS: Record<SummaryUnit, Prisma.Sql> = {
  DAY: Prisma.sql`w.work_date`,
  WEEK: Prisma.sql`date_trunc('week', w.work_date)::date`,
  MONTH: Prisma.sql`date_trunc('month', w.work_date)::date`,
};

/** 日・週・月ごとの作業時間。作業のない区切りも 0 として並べる */
export async function workByPeriod(unit: SummaryUnit, filter: Filter) {
  const rows = await db.$queryRaw<(TotalsRow & { bucket: Date })[]>`
    SELECT ${BUCKETS[unit]} AS bucket, ${TOTALS} FROM work_logs w WHERE ${whereOf(filter)} GROUP BY 1`;
  const found = new Map(rows.map((row) => [toIsoDate(row.bucket), row]));
  return bucketsBetween(unit, filter).map((bucket) => ({ bucket, unit, ...toTotals(found.get(bucket)) }));
}

export type WorkPeriodRow = Awaited<ReturnType<typeof workByPeriod>>[number];

const JOINS = Prisma.sql`work_logs w
  JOIN production_order_operations o ON o.id = w.operation_id
  JOIN production_orders r ON r.id = o.production_order_id
  JOIN items i ON i.id = r.item_id
  JOIN processes p ON p.id = o.process_id
  JOIN employees e ON e.id = w.employee_id
  JOIN departments d ON d.id = w.department_id`;

/** 集計の単位ごとの、ID・コード・名称・補足 */
const GROUPS: Record<WorkGroup, Prisma.Sql> = {
  // 期間の途中で異動した人は、部署ごとに分ける
  EMPLOYEE: Prisma.sql`e.id, e.code, e.name, d.name AS note`,
  DEPARTMENT: Prisma.sql`d.id, '' AS code, d.name, '' AS note`,
  PRODUCT: Prisma.sql`i.id, i.code, i.name, i.unit AS note`,
  PROCESS: Prisma.sql`p.id, p.code, p.name, '' AS note`,
  ORDER: Prisma.sql`r.id, r.number AS code, i.name, '' AS note`,
};

/** 社員・部署・製品・工程・製造指示ごとの作業時間。時間の長い順に返す */
export async function workByGroup(group: WorkGroup, filter: Filter) {
  const rows = await db.$queryRaw<(TotalsRow & { id: string; code: string; name: string; note: string })[]>`
    SELECT ${GROUPS[group]}, ${TOTALS} FROM ${JOINS} WHERE ${whereOf(filter)}
    GROUP BY 1, 2, 3, 4 ORDER BY minutes DESC, 2, 3`;
  return rows.map(({ id, code, name, note, ...row }) => ({ id, code, name, note, group, ...toTotals(row) }));
}

export type WorkGroupRow = Awaited<ReturnType<typeof workByGroup>>[number];

/** 期間と集計の単位を組み合わせた明細。出力で使う */
export async function workByPeriodAndGroup({ unit, group, department, ...dates }: SummaryParams) {
  const rows = await db.$queryRaw<(TotalsRow & { bucket: Date; id: string; code: string; name: string; note: string })[]>`
    SELECT ${BUCKETS[unit]} AS bucket, ${GROUPS[group]}, ${TOTALS} FROM ${JOINS}
    WHERE ${whereOf({ ...summaryRange({ unit, ...dates }), department })}
    GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 3, 4`;
  return rows.map(({ bucket, id, code, name, note, ...row }) => ({
    bucket: toIsoDate(bucket),
    unit,
    group,
    id,
    code,
    name,
    note,
    ...toTotals(row),
  }));
}

export type WorkDetailRow = Awaited<ReturnType<typeof workByPeriodAndGroup>>[number];

// ---- 指標と列 ----------------------------------------------

export const hoursOf = (minutes: number | Decimal) =>
  toDecimal(minutes).div(60).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toString();

/** 1,033.2時間 */
export const hoursText = (minutes: number | Decimal) => `${formatDecimal(hoursOf(minutes))}時間`;

const ratio = (part: Decimal | number, whole: Decimal | number, scale = 1) => {
  const total = toDecimal(whole);
  return total.lte(0) ? "" : toDecimal(part).div(total).toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toString();
};

/** 能率。標準時間を実績の時間で割った割合で、100% を超えると標準より速い */
export const efficiencyOf = (row: Pick<Totals, "standard" | "minutes">) => ratio(row.standard.mul(100), row.minutes);

/** 生産性。1 時間あたりの良品数 */
export const productivityOf = (row: Pick<Totals, "good" | "minutes">) => ratio(row.good.mul(60), row.minutes);

export const workTotalColumns = <Row extends Totals>(showCost: boolean): readonly Column<Row>[] => [
  ["作業時間(時間)", (row) => hoursOf(row.minutes), "number"],
  ["標準時間(時間)", (row) => hoursOf(row.standard), "number"],
  ["差(時間)", (row) => hoursOf(toDecimal(row.minutes).sub(row.standard)), "number"],
  ["能率(%)", efficiencyOf, "number"],
  ["時間外(時間)", (row) => hoursOf(row.overtime), "number"],
  ["手直し(時間)", (row) => hoursOf(row.rework), "number"],
  ["良品数", (row) => row.good.toString(), "number"],
  ["不良数", (row) => row.defect.toString(), "number"],
  ["良品/時間", productivityOf, "number"],
  ...(showCost
    ? ([["労務費(円)", (row) => row.labor.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString(), "number"]] as Column<Row>[])
    : []),
];

const GROUP_HEADS: Record<WorkGroup, readonly [code: string | null, name: string, note: string | null]> = {
  EMPLOYEE: ["社員番号", "氏名", "部署"],
  DEPARTMENT: [null, "部署", null],
  PRODUCT: ["製品コード", "製品名", "単位"],
  PROCESS: ["工程コード", "工程", null],
  ORDER: ["製造番号", "製品名", null],
};

export function groupColumns<Row extends { code: string; name: string; note: string }>(group: WorkGroup): readonly Column<Row>[] {
  const [code, name, note] = GROUP_HEADS[group];
  return [
    ...(code ? ([[code, (row) => row.code]] as Column<Row>[]) : []),
    [name, (row) => row.name],
    ...(note ? ([[note, (row) => row.note]] as Column<Row>[]) : []),
  ];
}

export const periodColumn: Column<{ unit: SummaryUnit; bucket: string }> = [
  "期間",
  (row) => bucketLabel(row.unit, row.bucket),
];

export const rangeText = ({ from, to }: { from: string; to: string }) => `${from.replaceAll("-", "/")}〜${to.replaceAll("-", "/")}`;

