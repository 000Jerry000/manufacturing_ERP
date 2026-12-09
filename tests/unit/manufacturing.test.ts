import { describe, expect, it } from "vitest";
import { explodeBom, materialCostOf, totalRequirements } from "@/features/boms/explosion";
import { withPeriods } from "@/features/boms/schema";
import { assessDelay } from "@/features/production/delay";
import { type ProgressStep, actualPercent, forecastEnd, plannedPercent } from "@/features/production/schedule";
import { workOrderNumber } from "@/features/production/schema";
import { actualBars } from "@/features/production-progress/gantt-bars";
import { accumulate, achievement, periodStart } from "@/features/production-progress/summary";
import type { BomRow } from "@/features/products/queries";
import { workLogSchema } from "@/features/work-logs/schema";
import { periodText, workTimesOf } from "@/features/work-logs/times";
import { Prisma } from "@/generated/prisma/client";
import { fromIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { WorkCalendar, mondayOf } from "@/lib/work-calendar";

const calendar = new WorkCalendar(new Map([["2026-12-10", false]]));

describe("部品構成の版", () => {
  const version = (revision: number, from: string) => ({ id: String(revision), revision, effectiveFrom: fromIsoDate(from) });

  it("次の版の適用開始日の前日まで使う", () => {
    const rows = withPeriods([version(1, "2026-06-01"), version(3, "2026-12-20"), version(2, "2026-10-01")], "2026-12-08");
    expect(rows.map((row) => [row.revision, row.from, row.to, row.status])).toEqual([
      [3, "2026-12-20", null, "FUTURE"],
      [2, "2026-10-01", "2026-12-19", "CURRENT"],
      [1, "2026-06-01", "2026-09-30", "ENDED"],
    ]);
  });

  it("適用開始日の当日から新しい版になり、同じ日の古い版は使わない", () => {
    const rows = withPeriods([version(1, "2026-06-01"), version(2, "2026-12-08"), version(3, "2026-12-08")], "2026-12-08");
    expect(rows.map((row) => [row.revision, row.to, row.status])).toEqual([
      [3, null, "CURRENT"],
      [2, null, "UNUSED"],
      [1, "2026-12-07", "ENDED"],
    ]);
  });
});

describe("部品構成の展開", () => {
  const item = (id: string, type: "MATERIAL" | "PRODUCT", unit: string, standardCost: string) =>
    ({ id, code: id, name: id, type, unit, standardCost }) as unknown as BomRow["lines"][number]["component"];
  const line = (component: ReturnType<typeof item>, quantity: string, lossRate = "0") => ({
    componentItemId: component.id,
    component,
    quantity: new Prisma.Decimal(quantity),
    lossRate: new Prisma.Decimal(lossRate),
    notes: "",
  });
  const bom = (revision: number, lines: ReturnType<typeof line>[]) => ({ revision, lines }) as unknown as BomRow;

  const bar = item("M1", "MATERIAL", "m", "100");
  const bolt = item("M2", "MATERIAL", "個", "5");
  const pin = item("P1", "PRODUCT", "個", "800");

  it("半製品の材料までたどり、同じ材料をまとめる", () => {
    const boms = new Map([["P1", bom(4, [line(bar, "0.05", "10"), line(bolt, "1")])]]);
    const tree = explodeBom(bom(1, [line(pin, "3"), line(bolt, "4")]), "10", boms);
    expect(tree[0]).toMatchObject({ path: "/P1", revision: 4 });
    expect(tree[0]!.children.map((node) => [node.path, String(node.required)])).toEqual([
      ["/P1/M1", "1.65"],
      ["/P1/M2", "30"],
    ]);
    const totals = totalRequirements(tree);
    expect(totals.map((row) => [row.component.id, String(row.required)])).toEqual([
      ["M1", "1.65"],
      ["M2", "70"],
      ["P1", "30"],
    ]);
    // 半製品の標準単価は、材料と二重になるため含めない
    expect(String(materialCostOf(totals))).toBe("515");
  });

  it("個数で数える部材は、ロスを見込んで切り上げる", () => {
    const [node] = explodeBom(bom(1, [line(bolt, "1", "3")]), "10", new Map());
    expect(String(node!.required)).toBe("11");
  });

  it("誤って循環した構成でも止まる", () => {
    const loop = new Map([["P1", bom(1, [line(pin, "1")])]]);
    expect(explodeBom(bom(1, [line(pin, "1")]), "1", loop)).toHaveLength(1);
  });
});

describe("進み具合と見込み", () => {
  const step = (values: Partial<ProgressStep>): ProgressStep => ({
    status: "PENDING",
    plannedDays: 1,
    plannedStart: "2026-12-07",
    plannedEnd: "2026-12-07",
    goodQuantity: 0,
    defectQuantity: 0,
    ...values,
  });
  // 12 月 10 日(木)は休業日
  const steps = [
    step({ status: "COMPLETED", goodQuantity: 95 }),
    step({ status: "IN_PROGRESS", plannedDays: 2, plannedStart: "2026-12-08", plannedEnd: "2026-12-09", goodQuantity: 40, defectQuantity: 10 }),
    step({ plannedStart: "2026-12-11", plannedEnd: "2026-12-11" }),
  ];

  it("不良が出て数が減っても、完了した工程は 100% とする", () => {
    expect(actualPercent(steps, 100)).toBe(50);
    expect(actualPercent([], 100)).toBe(0);
  });

  it("予定の割合は、昨日までの稼働日で数える", () => {
    expect(plannedPercent(steps, "2026-12-07", calendar)).toBe(0);
    expect(plannedPercent(steps, "2026-12-09", calendar)).toBe(50);
    // 休業日の分は進まない
    expect(plannedPercent(steps, "2026-12-11", calendar)).toBe(66);
    expect(plannedPercent(steps, "2026-12-12", calendar)).toBe(100);
  });

  it("残りの工程を今日から割り付けて、完了日を見込む", () => {
    expect(forecastEnd(steps, 100, "2026-12-08", calendar)).toBe("2026-12-11");
    // 1 日遅れると、次の工程も 1 稼働日ずれる
    expect(forecastEnd(steps, 100, "2026-12-11", calendar)).toBe("2026-12-14");
    expect(forecastEnd([step({ status: "COMPLETED" })], 100, "2026-12-08", calendar)).toBe("2026-12-08");
  });

  it("必要日を過ぎた遅れと、間に合わない見込みを区別し、止まっている工程を示す", () => {
    const order = {
      status: "IN_PROGRESS" as const,
      quantity: 100,
      dueDate: fromIsoDate("2026-12-11"),
      plannedStart: fromIsoDate("2026-12-07"),
      operations: steps.map((row, index) => ({
        ...row,
        plannedStart: fromIsoDate(row.plannedStart),
        plannedEnd: fromIsoDate(row.plannedEnd),
        process: { name: ["切断", "旋盤加工", "仕上げ"][index]! },
      })),
    };
    expect(assessDelay(order, "2026-12-08", calendar)).toMatchObject({ level: null, days: 0, cause: "" });
    expect(assessDelay(order, "2026-12-11", calendar)).toEqual({
      level: "EXPECTED",
      forecast: "2026-12-14",
      days: 3,
      cause: "「旋盤加工」が、予定の日までに終わっていません",
    });
    expect(assessDelay(order, "2026-12-14", calendar)).toMatchObject({ level: "LATE", forecast: "2026-12-15", days: 4 });
    expect(assessDelay({ ...order, status: "INSPECTION" }, "2026-12-14", calendar).cause).toContain("最終検査");
  });

  it("作業指示番号は、製造番号と工程の順番で決まる", () => {
    expect(workOrderNumber("MO-202612-0001", 3)).toBe("MO-202612-0001-03");
  });
});

describe("計画と実績", () => {
  it("累計と達成率を求める", () => {
    const rows = [
      { date: "a", planned: 10, actual: 0 },
      { date: "b", planned: 0, actual: 8 },
      { date: "c", planned: 5, actual: 4 },
    ];
    expect(accumulate(rows).map((row) => [row.planned, row.actual])).toEqual([
      [10, 0],
      [10, 8],
      [15, 12],
    ]);
    expect(achievement(15, 12)).toBe(80);
    expect(achievement(0, 12)).toBeNull();
  });

  it("期間は、今日を含む稼働日で数え、週は月曜から始める", () => {
    expect(periodStart("2026-12-11", 3, calendar)).toBe("2026-12-08");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
  });

  it("同じ日に行った工程の帯は、重ねずに並べ、実際の日付を説明に残す", () => {
    const operation = (name: string, actualStart: string | null, actualEnd: string | null, plannedEnd = "2026-12-31") => ({
      name,
      plannedStart: "2026-12-01",
      plannedEnd,
      actualStart,
      actualEnd,
    });
    const bars = actualBars(
      [
        operation("切断", "2026-12-01", "2026-12-03"),
        operation("旋盤加工", "2026-12-03", "2026-12-03"),
        operation("研削", "2026-12-03", "2026-12-05", "2026-12-04"),
        operation("仕上げ", "2026-12-07", null),
        operation("組立", null, null),
      ],
      "2026-12-08",
    );
    expect(bars.map((bar) => [bar.label, bar.start, bar.end, bar.isLate])).toEqual([
      ["切断・旋盤加工", "2026-12-01", "2026-12-03", false],
      ["研削", "2026-12-04", "2026-12-05", true],
      ["仕上げ", "2026-12-07", "2026-12-08", false],
    ]);
    expect(bars[1]!.title).toContain("2026-12-03〜2026-12-05");
    expect(bars[2]!.title).toContain("作業中");
  });
});

describe("作業の時間", () => {
  const times = { workDate: "2026-12-07", startTime: "08:30", endTime: "17:30", breakMinutes: 60 };

  it("開始から終了までの時間から、休憩を引く", () => {
    expect(workTimesOf(times)).toEqual({
      startedAt: new Date("2026-12-07T08:30:00+09:00"),
      endedAt: new Date("2026-12-07T17:30:00+09:00"),
      elapsed: 540,
      minutes: 480,
    });
  });

  it("終了が開始以前の時刻なら、翌日まで作業したものとする", () => {
    const night = workTimesOf({ ...times, startTime: "22:00", endTime: "02:00", breakMinutes: 0 });
    expect(night.minutes).toBe(240);
    expect(periodText({ workDate: fromIsoDate("2026-12-07"), ...night })).toBe("22:00〜翌02:00");
    expect(periodText({ workDate: fromIsoDate("2026-12-07"), startedAt: null, endedAt: null })).toBe("");
  });

  it("長すぎる作業と、作業時間が残らない休憩は、入力の誤りとして扱う", () => {
    const parse = (values: object) =>
      workLogSchema.safeParse({
        operationId: crypto.randomUUID(),
        employeeId: "",
        workType: "RUN",
        ...times,
        breakMinutes: "60",
        goodQuantity: "1",
        defectQuantity: "",
        defectCategoryId: "",
        notes: "",
        complete: "NO",
        ...values,
      });
    const pathsOf = (values: object) => parse(values).error?.issues.map((issue) => issue.path.join(".")) ?? [];
    expect(pathsOf({})).toEqual([]);
    expect(pathsOf({ endTime: "08:00" })).toEqual(["endTime"]);
    expect(pathsOf({ endTime: "09:30" })).toEqual(["breakMinutes"]);
    expect(pathsOf({ startTime: "8時" })).toEqual(["startTime"]);
    expect(pathsOf({ defectQuantity: "1" })).toEqual(["defectCategoryId"]);
    expect(String(toDecimal(parse({}).data!.goodQuantity))).toBe("1");
  });
});
