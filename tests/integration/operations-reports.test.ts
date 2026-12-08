import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { correctAttendance } from "@/features/attendance/correction-service";
import { listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema, correctionSchema } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { listCosts } from "@/features/costs/queries";
import { costListSchema } from "@/features/costs/schema";
import * as operations from "@/features/reports/operations";
import { productionByMonth, salesByMonth } from "@/features/reports/queries";
import { REPORT_TABLES } from "@/features/reports/tables";
import {
  WORK_GROUPS,
  type WorkGroup,
  addTotals,
  efficiencyOf,
  hoursOf,
  productivityOf,
  summaryRange,
  summarySchema,
  workByGroup,
  workByPeriod,
  workByPeriodAndGroup,
} from "@/features/work-logs/summary";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { type DecimalInput, Decimal, sum } from "@/lib/money";
import { fromIsoDate } from "@/lib/format";
import { addCalendarDays, addMonths, datesBetween, monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor, itemByCode } from "../support/actors";
import { productWarehouse, releasedPlan, today } from "../support/flows";
import { approveInspection, createInspection, moveAll, orderOf, record } from "../support/shopfloor";

afterAll(() => db.$disconnect());

const month = today.slice(0, 7);
const range = { from: addMonths(month, -5), to: month };
const days = { from: monthRange(range.from).from, to: monthRange(range.to).to };
const total = (values: DecimalInput[]) => sum(values).toString();

/** 作業、検査、完成まで終わった製造を 1 件用意し、ほかのテストの結果によらず集計できるようにする */
beforeAll(async () => {
  const id = await releasedPlan((await itemByCode("P00016")).id, "40");
  const [first, ...rest] = (await orderOf(id)).operations;
  await record(first!.id, { good: "39", defect: "1", minutes: 200, complete: true });
  for (const operation of rest) await record(operation.id, { good: "39", minutes: 60, complete: true });
  await moveAll(id, "ISSUE");
  const target = { type: "FINAL", targetId: id, warehouseId: productWarehouse.id } as const;
  const inspection = await createInspection({ ...target, quantity: "39", defect: "2" });
  await approveInspection(inspection.id);
});

describe("作業時間の集計", () => {
  const params = summarySchema.parse({ unit: "DAY", from: addCalendarDays(today, -45), to: today });

  it("日・週・月のどの区切りでも、どの単位でも、合計は作業実績と一致する", async () => {
    const filter = { from: params.from, to: params.to };
    const logs = await db.workLog.aggregate({
      where: {
        cancelledAt: null,
        minutes: { not: null },
        workDate: { gte: fromIsoDate(filter.from), lte: fromIsoDate(filter.to) },
      },
      _sum: { minutes: true, overtimeMinutes: true, standardMinutes: true, laborCost: true, goodQuantity: true },
      _count: true,
    });
    const expected = {
      logs: logs._count,
      minutes: logs._sum.minutes,
      overtime: logs._sum.overtimeMinutes,
      standard: String(logs._sum.standardMinutes),
      labor: String(logs._sum.laborCost),
      good: String(logs._sum.goodQuantity),
    };
    const summarize = (rows: Parameters<typeof addTotals>[0]) => {
      const { standard, labor, good, ...row } = addTotals(rows);
      return { logs: row.logs, minutes: row.minutes, overtime: row.overtime, standard: String(standard), labor: String(labor), good: String(good) };
    };
    for (const unit of ["DAY", "WEEK", "MONTH"] as const) {
      expect(summarize(await workByPeriod(unit, filter)), unit).toEqual(expected);
    }
    for (const group of Object.keys(WORK_GROUPS) as WorkGroup[]) {
      expect(summarize(await workByGroup(group, filter)), group).toEqual(expected);
      expect(summarize(await workByPeriodAndGroup({ ...params, group })), `${group}(明細)`).toEqual(expected);
    }
  });

  it("作業のない日も並べ、期間が長すぎるときは新しいほうを残す", async () => {
    const rows = await workByPeriod("DAY", { from: params.from, to: params.to });
    expect(rows.map((row) => row.bucket)).toEqual(datesBetween(params.from, params.to));
    const long = summaryRange({ unit: "DAY", from: "2020-01-01", to: today });
    expect(datesBetween(long.from, long.to)).toHaveLength(62);
    expect(summaryRange({ unit: "MONTH", from: "", to: "2026-03-10" })).toEqual({ from: "2025-10-01", to: "2026-03-10" });
    expect(summaryRange({ unit: "WEEK", from: "", to: "2026-12-08" }).from, "8 週前の月曜日").toBe("2026-10-19");
  });

  it("部署で絞り込み、能率と生産性を求める", async () => {
    const departments = await workByGroup("DEPARTMENT", params);
    const only = await workByGroup("EMPLOYEE", { ...params, department: departments[0]!.id });
    expect(addTotals(only).minutes).toBe(departments[0]!.minutes);
    const row = { standard: new Decimal(90), minutes: 100, good: new Decimal(50) };
    expect([efficiencyOf(row), productivityOf(row), hoursOf(100)]).toEqual(["90", "30", "1.7"]);
    expect(efficiencyOf({ ...row, minutes: 0 })).toBe("");
  });
});

describe("労務と原価の分析", () => {
  it("予定時間と実績時間は、工程別と製造別で一致する", async () => {
    const [orders, processes] = await Promise.all([operations.plannedHoursByOrder(range), operations.plannedHoursByProcess(range)]);
    expect(orders.length).toBeGreaterThan(0);
    expect(total(orders.map((row) => row.planned))).toBe(total(processes.map((row) => row.planned)));
    expect(total(orders.map((row) => row.actual))).toBe(total(processes.map((row) => row.actual)));
  });

  it("月別・費目別・製品別の原価は、製造原価の一覧と一致する", async () => {
    const list = await listCosts(costListSchema.parse(days));
    const [months, elements, products] = await Promise.all([
      operations.costsByMonth(range),
      operations.costsByElement(range),
      operations.costsByProduct(range),
    ]);
    for (const rows of [months, elements, products]) {
      expect(total(rows.map((row) => row.planned))).toBe(String(list.summary.planned));
      expect(total(rows.map((row) => row.actual))).toBe(String(list.summary.actual));
    }
    expect(total(months.map((row) => row.profit))).toBe(String(list.summary.profit));
    expect(total(products.map((row) => row.sales))).toBe(String(list.summary.sales));
    expect(months.reduce((count, row) => count + row.orders, 0)).toBe(list.total);
  });
});

describe("勤怠の分析", () => {
  it("月別・部署別・社員別の合計は、勤怠の一覧と一致し、残業の多い人を数える", async () => {
    const hr = await contextFor("hr");
    const calendar = await loadCalendar(db);
    const lastMonth = addMonths(month, -1);
    const { from, to } = monthRange(lastMonth);
    const employee = await db.employee.findUniqueOrThrow({ where: { code: "E0014" } });
    const before = await operations.attendanceByMonth(range);
    const dates = datesBetween(from, to).filter((date) => calendar.isWorking(date));
    // 1 日 3 時間の残業を続けて、45 時間を超える
    for (const date of dates) {
      const times = { startTime: "08:30", endTime: "20:30", breakMinutes: "60" };
      const input = { employeeId: employee.id, workDate: date, type: "WORK", ...times, notes: "", reason: "記録もれ" };
      await correctAttendance(hr, correctionSchema.parse(input));
    }
    const [months, departments, employees] = await Promise.all([
      operations.attendanceByMonth(range),
      operations.attendanceByDepartment(range),
      operations.attendanceByEmployee(range),
    ]);
    const list = await listMonthlyAttendance(attendanceListSchema.parse({ month: lastMonth }));
    const overtime = (rows: { overtimeMinutes: number }[]) => rows.reduce((minutes, row) => minutes + row.overtimeMinutes, 0);
    expect(months.find((row) => row.month === lastMonth)!.overtimeMinutes).toBe(overtime(list.map((row) => row.totals)));
    expect(overtime(departments)).toBe(overtime(months));
    expect(overtime(employees)).toBe(overtime(months));
    expect(operations.totalAttendance(months).overtimeMinutes).toBe(overtime(months));
    expect(overtime(months) - overtime(before)).toBe(dates.length * 180);
    const isOver = dates.length * 180 > operations.OVERTIME_LIMIT_MINUTES;
    expect(employees.find((row) => row.id === employee.id)!.overLimit).toBe(isOver ? 1 : 0);
  });
});

describe("品質の分析", () => {
  it("月別・種類別・品目別・分類別の数が、検査と作業実績に一致する", async () => {
    const [months, types, items, categories] = await Promise.all([
      operations.qualityByMonth(range),
      operations.qualityByType(range),
      operations.qualityByItem(range),
      operations.defectsByCategory(range),
    ]);
    const inspected = await db.inspection.aggregate({
      where: { status: "APPROVED", inspectionDate: { gte: fromIsoDate(days.from), lte: fromIsoDate(days.to) } },
      _count: true,
      _sum: { quantity: true, defectQuantity: true },
    });
    for (const rows of [months, types, items]) {
      expect(rows.reduce((count, row) => count + row.lots, 0)).toBe(inspected._count);
      expect(rows.every((row) => row.passed + row.special + row.failed === row.lots)).toBe(true);
      expect(total(rows.map((row) => row.quantity))).toBe(String(inspected._sum.quantity));
      expect(total(rows.map((row) => row.defects))).toBe(String(inspected._sum.defectQuantity));
    }
    const worked = await db.workLog.aggregate({
      where: { cancelledAt: null, minutes: { not: null }, workDate: { gte: fromIsoDate(days.from), lte: fromIsoDate(days.to) } },
      _sum: { defectQuantity: true },
    });
    expect(total(categories.map((row) => row.work))).toBe(String(worked._sum.defectQuantity));
    expect(total(categories.flatMap((row) => [row.process, row.final, row.receiving]))).toBe(String(inspected._sum.defectQuantity));
  });
});

describe("経営ダッシュボードと出力", () => {
  it("それぞれの分析と同じ数字になる", async () => {
    const [rows, sales, production, costs, quality] = await Promise.all([
      operations.managementByMonth(range),
      salesByMonth(range),
      productionByMonth(range),
      operations.costsByMonth(range),
      operations.qualityByMonth(range),
    ]);
    expect(rows.map((row) => row.month)).toEqual(sales.map((row) => row.month));
    expect(total(rows.map((row) => row.sales.amount))).toBe(total(sales.map((row) => row.amount)));
    expect(rows.map((row) => row.production.completed)).toEqual(production.map((row) => row.completed));
    expect(total(rows.map((row) => row.costs.actual))).toBe(total(costs.map((row) => row.actual)));
    expect(rows.map((row) => row.quality.lots)).toEqual(quality.map((row) => row.lots));
  });

  it.each(Object.entries(REPORT_TABLES))("%s の表を出力できる", async (_, definition) => {
    // 表ごとに行の型が違うため、ここでは型を区別しない
    const { load, columns, rowKey, total: totalRow } = definition as unknown as {
      load: (value: typeof range) => Promise<object[]>;
      columns: (permissions: ReadonlySet<string>) => [string, (row: object) => string][];
      rowKey: (row: object) => string;
      total?: (rows: object[]) => object;
    };
    const rows = await load(range);
    const all = totalRow && rows.length > 0 ? [...rows, totalRow(rows)] : rows;
    for (const row of all) {
      for (const [label, value] of columns(new Set(ALL_PERMISSIONS))) {
        expect(typeof value(row), label).toBe("string");
        expect(value(row), label).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
    expect(new Set(rows.map(rowKey)).size, "行を区別する値は重ならない").toBe(rows.length);
  });
});
