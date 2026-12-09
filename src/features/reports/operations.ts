import "server-only";
import { cache } from "react";
import { EMPTY_TOTALS, sumTotals } from "@/features/attendance/calc";
import { type MonthlyAttendance, listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema } from "@/features/attendance/schema";
import { type CostListRow, addBreakdowns, listCompletedCosts, profitTotals } from "@/features/costs/queries";
import { COST_ELEMENT_LABELS } from "@/features/costs/schema";
import type { MonthRange } from "@/features/reports/period";
import { monthsBetween } from "@/features/reports/period";
import {
  boundsOf,
  fillMonths,
  ordersByMonth,
  percentOf,
  productionByMonth,
  salesByMonth,
} from "@/features/reports/queries";
import { getSystemSetting } from "@/features/settings/service";
import { type WorkGroup, workByGroup, workByPeriod } from "@/features/work-logs/summary";
import type { Prisma } from "@/generated/prisma/client";
import type { InspectionType } from "@/generated/prisma/enums";
import { businessToday } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 労務・原価・勤怠・品質の集計と、経営ダッシュボードの指標。
 * 呼び出し側で、分析の種類ごとの権限(ANALYSES)を確認してから使うこと。
 */

type Numeric = Prisma.Decimal | null;
const of = (value: Numeric | undefined) => toDecimal(value ?? 0);

const daysOf = (range: MonthRange) => ({ from: monthRange(range.from).from, to: monthRange(range.to).to });

// ---- 勤怠 --------------------------------------------------

/**
 * 期間内の、社員ごと・月ごとの勤怠。1 つの画面で何度も使うため、同じ期間なら 1 回だけ読み込む。
 * 承認した月は承認した時点の集計を、それ以外の月は現在の記録を使う。
 */
const loadSheets = cache(async (from: string, to: string): Promise<MonthlyAttendance[]> => {
  const sheets: MonthlyAttendance[] = [];
  for (const month of monthsBetween({ from, to })) {
    sheets.push(...(await listMonthlyAttendance(attendanceListSchema.parse({ month }))));
  }
  return sheets;
});

/** limit は、業務の基準で決めた 1 か月の残業の上限(分)。超えた人を、注意が必要な人として示す */
const summarizeSheets = (sheets: MonthlyAttendance[], limit: number) => ({
  ...sumTotals(sheets.map((sheet) => sheet.totals)),
  employees: new Set(sheets.filter((sheet) => sheet.totals.workDays > 0).map((sheet) => sheet.employee.id)).size,
  maxOvertimeMinutes: Math.max(0, ...sheets.map((sheet) => sheet.totals.overtimeMinutes)),
  /** 残業が上限を超えた、社員と月の組み合わせの数 */
  overLimit: sheets.filter((sheet) => sheet.totals.overtimeMinutes > limit).length,
});

const overtimeLimit = async () => (await getSystemSetting()).overtimeLimitHours * 60;

export async function attendanceByMonth(range: MonthRange) {
  const limit = await overtimeLimit();
  const groups = Map.groupBy(await loadSheets(range.from, range.to), (sheet) => sheet.month);
  return monthsBetween(range).map((month) => ({ month, ...summarizeSheets(groups.get(month) ?? [], limit) }));
}

export type AttendanceMonthRow = Awaited<ReturnType<typeof attendanceByMonth>>[number];

export async function attendanceByDepartment(range: MonthRange) {
  const limit = await overtimeLimit();
  const groups = Map.groupBy(await loadSheets(range.from, range.to), (sheet) => sheet.employee.department.name);
  return [...groups]
    .map(([name, sheets]) => ({ name, ...summarizeSheets(sheets, limit) }))
    .toSorted((a, b) => b.overtimeMinutes - a.overtimeMinutes || (a.name < b.name ? -1 : 1));
}

export type AttendanceDepartmentRow = Awaited<ReturnType<typeof attendanceByDepartment>>[number];

export async function attendanceByEmployee(range: MonthRange) {
  const limit = await overtimeLimit();
  const groups = Map.groupBy(await loadSheets(range.from, range.to), (sheet) => sheet.employee.id);
  return [...groups]
    .map(([id, sheets]) => {
      const { code, name, department } = sheets.at(-1)!.employee;
      return { id, code, name, department: department.name, ...summarizeSheets(sheets, limit) };
    })
    // 期間中に退職した人などで、記録が 1 日もない人は並べない
    .filter((row) => row.workDays + row.leaveDays + row.absenceDays > 0)
    .toSorted((a, b) => b.overtimeMinutes - a.overtimeMinutes || (a.code < b.code ? -1 : 1));
}

export type AttendanceEmployeeRow = Awaited<ReturnType<typeof attendanceByEmployee>>[number];

export const totalAttendance = (rows: AttendanceMonthRow[]): Omit<AttendanceMonthRow, "month"> => ({
  ...rows.reduce((total, row) => sumTotals([total, pickTotals(row)]), EMPTY_TOTALS),
  employees: Math.max(0, ...rows.map((row) => row.employees)),
  maxOvertimeMinutes: Math.max(0, ...rows.map((row) => row.maxOvertimeMinutes)),
  overLimit: rows.reduce((total, row) => total + row.overLimit, 0),
});

const pickTotals = (row: typeof EMPTY_TOTALS) =>
  Object.fromEntries(
    (Object.keys(EMPTY_TOTALS) as (keyof typeof EMPTY_TOTALS)[]).map((key) => [key, row[key]]),
  ) as typeof EMPTY_TOTALS;

// ---- 労務 --------------------------------------------------

/** 月ごとの作業時間。作業した社員の勤務時間と比べ、製造に直接かけた時間の割合も示す */
export async function laborByMonth(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const [rows, sheets, workers] = await Promise.all([
    workByPeriod("MONTH", daysOf(range)),
    loadSheets(range.from, range.to),
    db.$queryRaw<{ month: string; employee_id: string }[]>`
      SELECT DISTINCT to_char(work_date, 'YYYY-MM') AS month, employee_id FROM work_logs
      WHERE cancelled_at IS NULL AND minutes IS NOT NULL AND work_date BETWEEN ${start}::date AND ${end}::date`,
  ]);
  const keys = new Set(workers.map((row) => `${row.month}/${row.employee_id}`));
  return rows.map((row) => {
    const month = row.bucket.slice(0, 7);
    const attended = sheets.filter((sheet) => sheet.month === month && keys.has(`${month}/${sheet.employee.id}`));
    return {
      ...row,
      month,
      workers: attended.length,
      attendedMinutes: attended.reduce((total, sheet) => total + sheet.totals.workedMinutes, 0),
    };
  });
}

export type LaborMonth = Awaited<ReturnType<typeof laborByMonth>>[number];

export const laborByGroup = (group: WorkGroup) => (range: MonthRange) => workByGroup(group, daysOf(range));

type PlannedRow = { planned: Numeric; actual: number };
const toPlanned = ({ planned, actual }: PlannedRow) => ({ planned: of(planned), actual: toDecimal(actual) });

/** 期間内に完成した製造指示の、社内の工程の予定時間と実績時間 */
export async function plannedHoursByOrder(range: MonthRange) {
  const { startAt, endAt } = boundsOf(range);
  const rows = await db.$queryRaw<
    (PlannedRow & { id: string; number: string; code: string; name: string; completed_at: Date })[]
  >`
    SELECT r.id, r.number, i.code, i.name, r.completed_at, SUM(o.planned_minutes) AS planned,
      COALESCE(SUM(w.minutes), 0)::int AS actual
    FROM production_orders r
    JOIN items i ON i.id = r.item_id
    JOIN production_order_operations o ON o.production_order_id = r.id AND NOT o.is_outsourced
    LEFT JOIN LATERAL (
      SELECT SUM(minutes) AS minutes FROM work_logs l WHERE l.operation_id = o.id AND l.cancelled_at IS NULL
    ) w ON true
    WHERE r.status = 'COMPLETED' AND r.completed_at >= ${startAt} AND r.completed_at < ${endAt}
    GROUP BY r.id, i.id ORDER BY r.completed_at DESC, r.number DESC`;
  return rows.map(({ planned, actual, completed_at, ...row }) => ({
    ...row,
    completedOn: businessToday(completed_at),
    ...toPlanned({ planned, actual }),
  }));
}

export type PlannedOrder = Awaited<ReturnType<typeof plannedHoursByOrder>>[number];

export async function plannedHoursByProcess(range: MonthRange) {
  const { startAt, endAt } = boundsOf(range);
  const rows = await db.$queryRaw<(PlannedRow & { id: string; name: string; orders: number })[]>`
    SELECT p.id, p.name, COUNT(DISTINCT r.id)::int AS orders, SUM(o.planned_minutes) AS planned,
      COALESCE(SUM(w.minutes), 0)::int AS actual
    FROM production_orders r
    JOIN production_order_operations o ON o.production_order_id = r.id AND NOT o.is_outsourced
    JOIN processes p ON p.id = o.process_id
    LEFT JOIN LATERAL (
      SELECT SUM(minutes) AS minutes FROM work_logs l WHERE l.operation_id = o.id AND l.cancelled_at IS NULL
    ) w ON true
    WHERE r.status = 'COMPLETED' AND r.completed_at >= ${startAt} AND r.completed_at < ${endAt}
    GROUP BY p.id ORDER BY p.sort_order, p.code`;
  return rows.map(({ planned, actual, ...row }) => ({ ...row, ...toPlanned({ planned, actual }) }));
}

export type PlannedProcess = Awaited<ReturnType<typeof plannedHoursByProcess>>[number];

// ---- 原価 --------------------------------------------------

const loadCosts = cache((from: string, to: string) => listCompletedCosts({ from, to }));

export const costsIn = (range: MonthRange) => {
  const { from, to } = daysOf(range);
  return loadCosts(from, to);
};

const summarizeCosts = (rows: CostListRow[]) => ({
  orders: rows.length,
  planned: sum(rows.map((row) => row.plannedTotal)),
  actual: sum(rows.map((row) => row.actualTotal)),
  elements: addBreakdowns(rows.map((row) => row.actual)),
  ...profitTotals(rows),
});

/** 完成した月ごとの、見込みと実際の原価、粗利 */
export async function costsByMonth(range: MonthRange) {
  const groups = Map.groupBy(await costsIn(range), (row) => businessToday(row.completedAt!).slice(0, 7));
  return monthsBetween(range).map((month) => ({ month, ...summarizeCosts(groups.get(month) ?? []) }));
}

export type CostMonth = Awaited<ReturnType<typeof costsByMonth>>[number];

export async function costsByElement(range: MonthRange) {
  const rows = await costsIn(range);
  const planned = addBreakdowns(rows.map((row) => row.planned));
  const actual = addBreakdowns(rows.map((row) => row.actual));
  const total = sum(Object.values(actual));
  return (Object.keys(COST_ELEMENT_LABELS) as (keyof typeof COST_ELEMENT_LABELS)[]).map((key) => ({
    key,
    name: COST_ELEMENT_LABELS[key] as string,
    planned: planned[key],
    actual: actual[key],
    share: percentOf(actual[key], total),
  }));
}

export type CostElement = Awaited<ReturnType<typeof costsByElement>>[number];

export async function costsByProduct(range: MonthRange) {
  const groups = Map.groupBy(await costsIn(range), (row) => row.itemId);
  return [...groups.values()]
    .map((rows) => ({
      ...rows[0]!.item,
      quantity: sum(rows.map((row) => row.completedQuantity)),
      ...summarizeCosts(rows),
    }))
    .toSorted((a, b) => b.actual.comparedTo(a.actual) || (a.code < b.code ? -1 : 1));
}

export type CostProduct = Awaited<ReturnType<typeof costsByProduct>>[number];

/** 見込みとの差が大きい製造。原因を調べる候補として示す */
const VARIANCE_LIMIT = 20;

export async function largestVariances(range: MonthRange) {
  return (await costsIn(range))
    .filter((row) => !row.variance.isZero())
    .toSorted((a, b) => b.variance.abs().comparedTo(a.variance.abs()))
    .slice(0, VARIANCE_LIMIT);
}

// ---- 品質 --------------------------------------------------

type LotRow = { lots: number; passed: number; special: number; failed: number; quantity: Numeric; defects: Numeric };

const toLots = (row: LotRow | undefined) => ({
  lots: row?.lots ?? 0,
  passed: row?.passed ?? 0,
  special: row?.special ?? 0,
  failed: row?.failed ?? 0,
  quantity: of(row?.quantity),
  defects: of(row?.defects),
});

/** 承認した検査を、検査日の月ごとに集計する。不適合の報告は発生日の月で数える */
export async function qualityByMonth(range: MonthRange) {
  const { start, end, startAt, endAt } = boundsOf(range);
  const [lots, reported, closed] = await Promise.all([
    db.$queryRaw<(LotRow & { month: string })[]>`
      SELECT to_char(inspection_date, 'YYYY-MM') AS month, COUNT(*)::int AS lots,
        COUNT(*) FILTER (WHERE result = 'PASSED')::int AS passed,
        COUNT(*) FILTER (WHERE result = 'SPECIAL')::int AS special,
        COUNT(*) FILTER (WHERE result = 'FAILED')::int AS failed,
        SUM(quantity) AS quantity, SUM(defect_quantity) AS defects
      FROM inspections WHERE status = 'APPROVED' AND inspection_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1`,
    db.$queryRaw<{ month: string; count: number }[]>`
      SELECT to_char(occurred_on, 'YYYY-MM') AS month, COUNT(*)::int AS count FROM defect_reports
      WHERE status <> 'CANCELLED' AND occurred_on BETWEEN ${start}::date AND ${end}::date GROUP BY 1`,
    db.$queryRaw<{ month: string; count: number; days: number }[]>`
      SELECT to_char(closed_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM') AS month, COUNT(*)::int AS count,
        SUM((closed_at AT TIME ZONE 'Asia/Tokyo')::date - occurred_on)::int AS days
      FROM defect_reports WHERE status = 'CLOSED' AND closed_at >= ${startAt} AND closed_at < ${endAt} GROUP BY 1`,
  ]);
  return fillMonths(range, lots, (month, row) => {
    const finished = closed.find((item) => item.month === month);
    return {
      month,
      ...toLots(row),
      reports: reported.find((item) => item.month === month)?.count ?? 0,
      closed: finished?.count ?? 0,
      /** 発生から完了までの日数の合計。平均を求めるために使う */
      closedDays: finished?.days ?? 0,
    };
  });
}

export type QualityMonth = Awaited<ReturnType<typeof qualityByMonth>>[number];

export async function qualityByType(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<(LotRow & { type: InspectionType })[]>`
    SELECT type, COUNT(*)::int AS lots,
      COUNT(*) FILTER (WHERE result = 'PASSED')::int AS passed,
      COUNT(*) FILTER (WHERE result = 'SPECIAL')::int AS special,
      COUNT(*) FILTER (WHERE result = 'FAILED')::int AS failed,
      SUM(quantity) AS quantity, SUM(defect_quantity) AS defects
    FROM inspections WHERE status = 'APPROVED' AND inspection_date BETWEEN ${start}::date AND ${end}::date
    GROUP BY type ORDER BY type`;
  return rows.map(({ type, ...row }) => ({ type, ...toLots(row) }));
}

export type QualityType = Awaited<ReturnType<typeof qualityByType>>[number];

/** 品目ごとの検査の結果。材料は受入検査、製品は工程内検査と最終検査 */
export async function qualityByItem(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<(LotRow & { id: string; code: string; name: string; item_type: string; reports: number })[]>`
    SELECT i.id, i.code, i.name, i.type AS item_type, COALESCE(q.lots, 0)::int AS lots, COALESCE(q.passed, 0)::int AS passed,
      COALESCE(q.special, 0)::int AS special, COALESCE(q.failed, 0)::int AS failed, q.quantity, q.defects,
      COALESCE(n.reports, 0)::int AS reports
    FROM items i
    LEFT JOIN (
      SELECT item_id, COUNT(*) AS lots, COUNT(*) FILTER (WHERE result = 'PASSED') AS passed,
        COUNT(*) FILTER (WHERE result = 'SPECIAL') AS special, COUNT(*) FILTER (WHERE result = 'FAILED') AS failed,
        SUM(quantity) AS quantity, SUM(defect_quantity) AS defects
      FROM inspections WHERE status = 'APPROVED' AND inspection_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY item_id
    ) q ON q.item_id = i.id
    LEFT JOIN (
      SELECT item_id, COUNT(*) AS reports FROM defect_reports
      WHERE status <> 'CANCELLED' AND occurred_on BETWEEN ${start}::date AND ${end}::date GROUP BY item_id
    ) n ON n.item_id = i.id
    WHERE q.item_id IS NOT NULL OR n.item_id IS NOT NULL
    ORDER BY COALESCE(q.defects, 0) / NULLIF(q.quantity, 0) DESC NULLS LAST, i.code`;
  return rows.map(({ id, code, name, item_type, reports, ...row }) => ({
    id,
    code,
    name,
    isMaterial: item_type === "MATERIAL",
    reports,
    ...toLots(row),
  }));
}

export type QualityItem = Awaited<ReturnType<typeof qualityByItem>>[number];

/** 不良の分類ごとの数を、見つけた場面で分ける */
export async function defectsByCategory(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<
    { id: string; name: string; work: Numeric; process: Numeric; final: Numeric; receiving: Numeric; total: Numeric }[]
  >`
    SELECT c.id, c.name,
      SUM(d.quantity) FILTER (WHERE d.place = 'WORK') AS work,
      SUM(d.quantity) FILTER (WHERE d.place = 'IN_PROCESS') AS process,
      SUM(d.quantity) FILTER (WHERE d.place = 'FINAL') AS final,
      SUM(d.quantity) FILTER (WHERE d.place = 'RECEIVING') AS receiving,
      SUM(d.quantity) AS total
    FROM (
      SELECT defect_category_id, defect_quantity AS quantity, 'WORK' AS place FROM work_logs
      WHERE cancelled_at IS NULL AND minutes IS NOT NULL AND defect_quantity > 0
        AND work_date BETWEEN ${start}::date AND ${end}::date
      UNION ALL
      SELECT l.defect_category_id, l.quantity, i.type::text FROM inspection_defects l
      JOIN inspections i ON i.id = l.inspection_id
      WHERE i.status = 'APPROVED' AND i.inspection_date BETWEEN ${start}::date AND ${end}::date
    ) d JOIN defect_categories c ON c.id = d.defect_category_id
    GROUP BY c.id ORDER BY total DESC, c.sort_order, c.code`;
  const total = sum(rows.map((row) => of(row.total)));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    work: of(row.work),
    process: of(row.process),
    final: of(row.final),
    receiving: of(row.receiving),
    total: of(row.total),
    share: percentOf(of(row.total), total),
  }));
}

export type DefectCategoryTotal = Awaited<ReturnType<typeof defectsByCategory>>[number];

/** 仕入先ごとの受入検査の結果 */
export async function qualityBySupplier(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<(LotRow & { id: string; code: string; name: string })[]>`
    SELECT s.id, s.code, s.name, COUNT(*)::int AS lots,
      COUNT(*) FILTER (WHERE i.result = 'PASSED')::int AS passed,
      COUNT(*) FILTER (WHERE i.result = 'SPECIAL')::int AS special,
      COUNT(*) FILTER (WHERE i.result = 'FAILED')::int AS failed,
      SUM(i.quantity) AS quantity, SUM(i.defect_quantity) AS defects
    FROM inspections i
    JOIN goods_receipt_lines l ON l.id = i.goods_receipt_line_id
    JOIN goods_receipts r ON r.id = l.goods_receipt_id
    JOIN suppliers s ON s.id = r.supplier_id
    WHERE i.status = 'APPROVED' AND i.inspection_date BETWEEN ${start}::date AND ${end}::date
    GROUP BY s.id ORDER BY failed DESC, lots DESC, s.code`;
  return rows.map(({ id, code, name, ...row }) => ({ id, code, name, ...toLots(row) }));
}

export type QualitySupplier = Awaited<ReturnType<typeof qualityBySupplier>>[number];

// ---- 経営ダッシュボード ------------------------------------

const average = (total: number | Decimal, count: number) =>
  count === 0 ? null : toDecimal(total).div(count).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);

/** 月ごとの主な指標。それぞれの分析と同じ集計を使うため、数字は各画面と一致する */
export async function managementByMonth(range: MonthRange) {
  const [sales, orders, production, labor, costs, attendance, quality] = await Promise.all([
    salesByMonth(range),
    ordersByMonth(range),
    productionByMonth(range),
    laborByMonth(range),
    costsByMonth(range),
    attendanceByMonth(range),
    qualityByMonth(range),
  ]);
  return sales.map((row, index) => ({
    month: row.month,
    sales: row,
    orders: orders[index]!,
    production: production[index]!,
    labor: labor[index]!,
    costs: costs[index]!,
    quality: quality[index]!,
    attendance: attendance[index]!,
    /** 1 人あたりの残業時間 */
    averageOvertime: average(
      toDecimal(attendance[index]!.overtimeMinutes).div(60),
      attendance[index]!.employees,
    ),
  }));
}

export type ManagementMonth = Awaited<ReturnType<typeof managementByMonth>>[number];

