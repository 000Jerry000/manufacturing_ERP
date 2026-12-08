import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCalendar } from "@/features/calendar/service";
import { getWorkRates, listCostPolicies, listProcessRates, listRateHistory } from "@/features/cost-rates/queries";
import { costPolicySchema, employeeRateSchema, processRateSchema, rateHistorySchema } from "@/features/cost-rates/schema";
import * as rates from "@/features/cost-rates/service";
import { getActualCosts, listCostHistory, listCosts } from "@/features/costs/queries";
import { costHistorySchema, costListSchema } from "@/features/costs/schema";
import * as inspections from "@/features/inspections/service";
import * as production from "@/features/production/service";
import { workLogSchema } from "@/features/work-logs/schema";
import * as work from "@/features/work-logs/service";
import { fromIsoDate } from "@/lib/format";
import { timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import { accounting, employeeIdOf, planInput, planTarget, planner, productWarehouse, releasedPlan, today } from "../support/flows";
import { approveInspection, createInspection, inspectionTarget, moveAll, orderOf, record, worker } from "../support/shopfloor";

const calendar = await loadCalendar(db);
/** 基準を変える日。過ぎた日からは変えられないため、この日に作業したことにして確かめる */
const start = calendar.shift(today, 3);
const next = calendar.shift(start, 1);
const last = calendar.shift(start, 2);
const workerId = await employeeIdOf(worker);
const process = await db.process.findUniqueOrThrow({ where: { code: "OP020" } });

const policy = (effectiveFrom: string, values: Partial<Record<string, string>> = {}) =>
  rates.addCostPolicy(
    accounting,
    costPolicySchema.parse({
      effectiveFrom,
      laborMethod: "PROCESS",
      overtimePremium: "25",
      overheadMethod: "PROCESS_HOUR",
      overheadRate: "0",
      notes: "",
      ...values,
    }),
  );
const processRate = (effectiveFrom: string, laborRate: string, overheadRate: string) =>
  rates.addProcessRate(accounting, processRateSchema.parse({ processId: process.id, effectiveFrom, laborRate, overheadRate, notes: "" }));

/** ほかのテストの原価に影響しないよう、登録した基準と単価を消す */
const clean = async () => {
  const where = { effectiveFrom: { gte: fromIsoDate(today) } };
  await db.costPolicy.deleteMany({ where });
  await db.processRate.deleteMany({ where });
  await db.employeeRate.deleteMany({ where });
};
beforeAll(clean);
afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("基準と単価の登録", () => {
  it("過ぎた日からは適用できず、適用を始めたものは取り消せない", async () => {
    const yesterday = calendar.shift(today, -1);
    await expect(policy(yesterday)).rejects.toThrow("過ぎた日の原価は変えられません");
    await expect(processRate(yesterday, "1", "1")).rejects.toThrow("過ぎた日の原価は変えられません");
    const { current } = await listCostPolicies();
    await expect(rates.removeCostPolicy(accounting, current)).rejects.toThrow("適用を始めたものは取り消せません");

    await policy(start);
    const planned = (await listCostPolicies()).rows.find((row) => row.isFuture)!;
    expect(planned.overtimePremium.toString()).toBe("25");
    await rates.removeCostPolicy(accounting, planned);
    expect((await listCostPolicies()).rows.filter((row) => row.isFuture)).toEqual([]);
  });

  it("同じ日の登録は置き換え、外注する工程には登録できない", async () => {
    await processRate(start, "4000", "2000");
    await processRate(start, "4200", "2100");
    const row = (await listProcessRates()).find((item) => item.id === process.id)!;
    expect(String(row.next?.laborRate)).toBe("4200");
    expect(String(row.current?.laborRate)).not.toBe("4200");
    const history = await listRateHistory(rateHistorySchema.parse({ q: process.code, kind: "PROCESS" }));
    expect(history.rows.filter((item) => item.isFuture)).toHaveLength(1);
    const audits = await db.auditLog.findMany({ where: { entityType: "costRate", entityId: process.id } });
    expect(audits).toHaveLength(2);

    const outsourced = await db.process.findUniqueOrThrow({ where: { code: "OP060" } });
    const input = { processId: outsourced.id, effectiveFrom: start, laborRate: "1", overheadRate: "1", notes: "" };
    await expect(rates.addProcessRate(accounting, processRateSchema.parse(input))).rejects.toThrow("外注単価で計算します");
  });
});

describe("作業実績の原価", () => {
  /** 指定した日に、16 時半から 19 時半まで作業する。17 時半からの 2 時間が時間外になる */
  const workOn = async (date: string, operationId: string) => {
    const { id } = await work.recordWork(
      { ...worker, now: timeOn(date, "20:00") },
      workLogSchema.parse({
        operationId,
        employeeId: "",
        workType: "RUN",
        workDate: date,
        startTime: "16:30",
        endTime: "19:30",
        breakMinutes: "0",
        goodQuantity: "10",
        defectQuantity: "",
        defectCategoryId: "",
        complete: "NO",
        notes: "",
      }),
    );
    return db.workLog.findUniqueOrThrow({ where: { id } });
  };
  const costs = (log: { laborCost: object; overheadCost: object }) => [String(log.laborCost), String(log.overheadCost)];

  it("作業した日の基準と単価で計算し、登録済みの実績は変わらない", async () => {
    await clean();
    const id = await releasedPlan((await itemByCode("P00012")).id, "100");
    const [turning] = (await orderOf(id)).operations;
    expect(turning!.processId).toBe(process.id);
    const before = await record(turning!.id, { good: "10", minutes: 60 });
    const original = await db.workLog.findUniqueOrThrow({ where: { id: before.id } });

    await processRate(start, "3600", "1800");
    await policy(start);
    await rates.addEmployeeRate(
      accounting,
      employeeRateSchema.parse({ employeeId: workerId, effectiveFrom: next, hourlyRate: "3000", notes: "" }),
    );
    await policy(next, { laborMethod: "EMPLOYEE", overheadMethod: "LABOR_COST", overheadRate: "50" });
    await policy(last, { overtimePremium: "0", overheadMethod: "COMMON_HOUR", overheadRate: "2000" });

    // 3600 × (3 時間 + 2 時間 × 25%)、1800 × 3 時間
    const first = await workOn(start, turning!.id);
    expect([first.minutes, first.overtimeMinutes]).toEqual([180, 120]);
    expect(costs(first)).toEqual(["12600", "5400"]);
    // 社員の単価 3000 × 3.5 時間、労務費の単価の 50% × 3 時間
    expect(costs(await workOn(next, turning!.id))).toEqual(["10500", "4500"]);
    expect(costs(await workOn(last, turning!.id))).toEqual(["10800", "6000"]);
    expect(costs(await db.workLog.findUniqueOrThrow({ where: { id: original.id } }))).toEqual(costs(original));
    // 加工 1 個の標準時間に、出来高を掛けた時間を標準とする
    expect(String(first.standardMinutes)).toBe(String(turning!.runMinutes.mul(10)));

    // 社員の単価がない人には、工程の単価を使う
    const other = { processId: process.id, employeeId: await employeeIdOf(planner) };
    expect((await getWorkRates(db, next, other)).laborRate).toBe("3600");
  });

  it("材料費に対する配賦では、見込みも実際も、材料費から製造間接費を求める", async () => {
    await clean();
    await policy(today, { overheadMethod: "MATERIAL_COST", overheadRate: "10" });
    const { id } = await production.createProductionOrder(planner, planInput((await itemByCode("P00012")).id, "50"));
    await production.releaseProductionOrder(planner, await planTarget(id));
    const planned = await db.productionOrder.findUniqueOrThrow({ where: { id } });
    const tenth = (value: { toString(): string }) => Math.round(Number(value.toString()) / 10);
    expect(Math.abs(Number(planned.plannedOverheadCost) - tenth(planned.plannedMaterialCost))).toBeLessThanOrEqual(1);
    await moveAll(id, "ISSUE");
    const actual = (await getActualCosts(db, [id])).get(id)!;
    expect(actual.material.gt(0)).toBe(true);
    expect(Math.abs(actual.overhead.toNumber() - tenth(actual.material))).toBeLessThanOrEqual(1);
    await moveAll(id, "RETURN");
    expect((await getActualCosts(db, [id])).get(id)!.overhead.toString()).toBe("0");
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
    await clean();
  });
});

describe("原価の履歴", () => {
  it("完成を取り消して登録し直すと、取り消した原価も残す。販売金額から粗利を求める", async () => {
    const item = await itemByCode("P00012");
    const id = await releasedPlan(item.id, "20");
    const { number, operations } = await orderOf(id);
    for (const operation of operations) await record(operation.id, { good: "20", minutes: 30, complete: true });
    await moveAll(id, "ISSUE");
    const finish = async () => {
      const row = await createInspection({ type: "FINAL", targetId: id, warehouseId: productWarehouse.id, quantity: "20" });
      await approveInspection(row.id);
      return row.id;
    };
    const first = await finish();
    await inspections.cancelInspection(planner, await inspectionTarget(first), "数え間違い");
    await finish();

    const history = async (state: string) => (await listCostHistory(costHistorySchema.parse({ q: number, state }))).rows;
    expect((await history("ALL")).map((row) => row.cancelledAt !== null).toSorted()).toEqual([false, true]);
    expect(await history("VALID")).toHaveLength(1);

    const { rows } = await listCosts(costListSchema.parse({ q: number }));
    const product = await db.product.findUniqueOrThrow({ where: { itemId: item.id } });
    // 在庫のための製造は、標準販売単価で見積もる
    expect(rows[0]!.sales).toMatchObject({ isEstimate: true });
    expect(String(rows[0]!.sales!.amount)).toBe(String(product.standardPrice.mul(20)));
    expect(String(rows[0]!.profit)).toBe(String(rows[0]!.sales!.amount.sub(rows[0]!.actualTotal)));
  });
});
