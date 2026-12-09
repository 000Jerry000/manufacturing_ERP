import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getProductionOrder, listOpenOrderLines } from "@/features/production/queries";
import { orderFlow } from "@/features/sales-orders/flow";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { materialWarehouse, newCustomer, planner, positionOf, productWarehouse, releasedPlan, warehouse } from "../../support/flows";
import { race, refused, send, submit } from "../../support/send";
import { defectId, orderOf } from "../../support/shopfloor";
import { auditOf, targetOf } from "../../support/versions";
import { type Workshop, newWorker, newWorkshop, orderFor, stock, workday } from "../../support/workshop";

/** シナリオ 4: 製造の開始から、工程ごとの実績、検査、完成、実際原価まで */

const production = await import("@/features/production/actions");
const work = await import("@/features/work-logs/actions");
const inspections = await import("@/features/inspections/actions");

const expectConsistent = await watchConsistency();
const customer = await newCustomer();
let shop: Workshop;
let turner: Awaited<ReturnType<typeof newWorker>>;
let finisher: Awaited<ReturnType<typeof newWorker>>;

/** 稼働日の、決まった時刻に操作したことにする */
const at = (time: string) => vi.setSystemTime(timeOn(workday, time));
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(async () => {
  vi.useRealTimers();
  await db.$disconnect();
});

beforeEach(async () => {
  at("08:00");
  shop = await newWorkshop();
  turner = await newWorker("試験 一郎");
  finisher = await newWorker("試験 二郎");
  await stock(shop.bar, "30");
  await stock(shop.bolt, "400");
});

const start = (operationId: string) => ({ operationId, workType: "RUN" as const });
const finish = async (logId: string, good: string, defect = "", complete = false) => ({
  ...(await targetOf("workLog", logId)),
  breakMinutes: "0",
  goodQuantity: good,
  defectQuantity: defect,
  defectCategoryId: defect ? await defectId("DIMENSION") : "",
  complete: complete ? ("YES" as const) : ("NO" as const),
  notes: "",
});

async function materialInput(orderId: string, direction: "ISSUE" | "RETURN", quantities: string[]) {
  const { materials } = await orderOf(orderId);
  return {
    productionOrderId: orderId,
    direction,
    movedOn: workday,
    lines: materials.map((line, index) => ({
      materialId: line.id,
      warehouseId: materialWarehouse.id,
      issued: line.issuedQuantity.toString(),
      quantity: quantities[index] ?? "",
    })),
  };
}

const finalInspection = async (orderId: string, quantity: string, defect = "") => ({
  type: "FINAL" as const,
  targetId: orderId,
  warehouseId: productWarehouse.id,
  inspectionDate: workday,
  inspectorId: turner.employeeId,
  standardId: "",
  quantity,
  notes: "",
  measurements: [
    { standardItemId: "", name: "外径", lowerLimit: "19.98", upperLimit: "20.02", unit: "mm", measuredValue: "20.01", judgement: "PASS" as const, notes: "" },
  ],
  defects: defect ? [{ defectCategoryId: await defectId("APPEARANCE"), quantity: defect, notes: "打痕" }] : [],
});

/** 完成の登録。追加で消費する部材はない */
const completion = async (inspectionId: string, orderId: string) => ({
  ...(await targetOf("inspection", inspectionId)),
  lines: (await materialInput(orderId, "ISSUE", [])).lines,
});

/** 1 人で、すべての工程を 1 回ずつ記録し、最終検査の承認を申請する */
async function inspected(orderId: string, quantity: string) {
  await send(turner, production.moveMaterialsAction, await materialInput(orderId, "ISSUE", ["21", "160"]));
  for (const [index, operation] of (await orderOf(orderId)).operations.entries()) {
    at(`${String(9 + index).padStart(2, "0")}:00`);
    const { id } = await send(turner, work.startWorkAction, start(operation.id));
    at(`${String(9 + index).padStart(2, "0")}:30`);
    await send(turner, work.finishWorkAction, await finish(id, quantity, "", true));
  }
  const { id } = await send(turner, inspections.createInspectionAction, await finalInspection(orderId, quantity));
  await send(turner, inspections.requestInspectionApprovalAction, await targetOf("inspection", id));
  return id;
}

it("2 人で 2 つの工程を分担して作り、不良を除いた数が完成品の在庫になり、実際原価が決まる", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "40", "2500"]]);
  const id = await releasedPlan(shop.shaft, "40", order.lineIds[0]!);
  const [lathe, finishing] = (await orderOf(id)).operations;

  at("08:30");
  await send(turner, production.moveMaterialsAction, await materialInput(id, "ISSUE", ["21", "160"]));
  await refused(finisher, work.startWorkAction, start(finishing!.id), "加工する物がまだ届いていません");
  const first = await send(turner, work.startWorkAction, start(lathe!.id));
  await refused(turner, work.startWorkAction, start(lathe!.id), "作業中の記録があります");
  expect((await getProductionOrder(id))!.status).toBe("IN_PROGRESS");

  // 旋盤: 8:30〜10:20 に 25 個、10:30〜11:10 に 14 個と不良 1 個。合わせて 150 分
  at("10:20");
  await refused(finisher, work.finishWorkAction, await finish(first.id, "25"), "ほかの社員の作業は登録できません");
  await refused(turner, work.finishWorkAction, await finish(first.id, "41"), "製造数(40個)を超えます");
  await send(turner, work.finishWorkAction, await finish(first.id, "25"));
  await refused(turner, work.finishWorkAction, await finish(first.id, "25"), "既に終了しています");

  // 仕上げは、届いた 25 個から始める。10:20〜11:00 に 25 個、13:00〜13:30 に 13 個と不良 1 個。合わせて 70 分
  const second = await send(finisher, work.startWorkAction, start(finishing!.id));
  at("10:30");
  const third = await send(turner, work.startWorkAction, start(lathe!.id));
  at("11:00");
  await refused(finisher, work.finishWorkAction, await finish(second.id, "26"), "良品数(25個)を超えます");
  await send(finisher, work.finishWorkAction, await finish(second.id, "25"));
  at("11:10");
  await send(turner, work.finishWorkAction, await finish(third.id, "14", "1", true));
  // 仕上げが残っている間は、最終検査に進めない
  await refused(turner, inspections.createInspectionAction, await finalInspection(id, "25"), "すべての工程が完了した");
  at("13:00");
  const fourth = await send(finisher, work.startWorkAction, start(finishing!.id));
  at("13:30");
  await send(finisher, work.finishWorkAction, await finish(fourth.id, "13", "1", true));

  const made = (await getProductionOrder(id))!;
  expect(made.status).toBe("INSPECTION");
  expect(made.operations.map((row) => [row.status, String(row.goodQuantity), String(row.defectQuantity)])).toEqual([
    ["COMPLETED", "39", "1"],
    ["COMPLETED", "38", "1"],
  ]);

  // 使わなかった丸棒 1 本を戻し、38 個を検査して、1 個を不良にする
  at("14:00");
  await send(turner, production.moveMaterialsAction, await materialInput(id, "RETURN", ["1", ""]));
  await refused(turner, inspections.createInspectionAction, await finalInspection(id, "39"), "良品(38個)の全数");
  const inspection = await send(turner, inspections.createInspectionAction, await finalInspection(id, "38", "1"));
  await refused(planner, inspections.completeProductionAction, await completion(inspection.id, id), "承認待ち");
  await send(turner, inspections.requestInspectionApprovalAction, await targetOf("inspection", inspection.id));
  await refused(turner, inspections.completeProductionAction, await completion(inspection.id, id), "権限がありません");
  expect(String((await positionOf(shop.shaft)).onHand)).toBe("0");

  at("15:00");
  const input = await completion(inspection.id, id);
  const { done } = await race(...[1, 2].map(() => submit(planner, inspections.completeProductionAction, input)));
  expect(done).toHaveLength(1);
  const completed = (await getProductionOrder(id))!;
  expect([completed.status, String(completed.completedQuantity)]).toEqual(["COMPLETED", "37"]);

  // 材料 20 × 500 + 160 × 20、労務費 150 分 × 3,000 円 + 70 分 × 2,400 円、経費 150 分 × 1,200 円 + 70 分 × 600 円
  const cost = await db.productionCost.findFirstOrThrow({ where: { productionOrderId: id, cancelledAt: null } });
  expect(
    [cost.materialCost, cost.laborCost, cost.overheadCost, cost.outsourcingCost, cost.totalCost, cost.completedQuantity].map(String),
  ).toEqual(["13200", "10300", "3700", "0", "27200", "37"]);

  // 完成品は、標準原価の 600 円で 37 個入庫する。実際原価との差は、製造指示の差異になる。材料は、使った分だけ減る
  const shaft = await db.itemStock.findUniqueOrThrow({ where: { itemId: shop.shaft } });
  expect([shaft.quantity, shaft.averageCost].map(String)).toEqual(["37", "600"]);
  expect(String((await positionOf(shop.bar)).onHand)).toBe("10");
  expect(String((await positionOf(shop.bolt)).onHand)).toBe("240");
  const produced = await db.stockMovement.findMany({ where: { productionOrderId: id, type: "PRODUCTION" } });
  expect(produced.map((row) => [row.quantity, row.amount].map(String))).toEqual([["37", "22200"]]);

  // 受注の画面では、生産が 92% 完成。足りない 3 個は、追加の計画を待つ
  expect(orderFlow((await getSalesOrder(order.orderId))!, []).find((step) => step.label === "生産")).toMatchObject({ state: "active" });
  expect(String((await listOpenOrderLines()).find((line) => line.id === order.lineIds[0])!.unplanned)).toBe("3");
  expect((await auditOf(inspection.id)).length).toBeGreaterThanOrEqual(3);
  await expectConsistent();
});

describe("部材の出庫", () => {
  it("在庫より多くは出せず、2 つの製造指示が同時に出しても、マイナスにならない", async () => {
    const [first, second] = [await releasedPlan(shop.shaft, "40"), await releasedPlan(shop.shaft, "40")];
    await refused(turner, production.moveMaterialsAction, await materialInput(first, "ISSUE", ["31"]), "在庫が不足しています");
    const { done, reasons } = await race(
      submit(turner, production.moveMaterialsAction, await materialInput(first, "ISSUE", ["21"])),
      submit(finisher, production.moveMaterialsAction, await materialInput(second, "ISSUE", ["21"])),
    );
    expect(done).toHaveLength(1);
    expect(reasons[0]).toContain("在庫が不足しています");
    expect(String((await positionOf(shop.bar)).onHand)).toBe("9");
    await expectConsistent();
  });

  it("同じ出庫を、作業者と倉庫が同時に登録しても、1 回だけ出す", async () => {
    const id = await releasedPlan(shop.shaft, "20");
    const input = await materialInput(id, "ISSUE", ["10", "80"]);
    const { done, reasons } = await race(
      submit(turner, production.moveMaterialsAction, input),
      submit(warehouse, production.moveMaterialsAction, input),
    );
    expect(done).toHaveLength(1);
    expect(reasons[0]).toContain("出庫か戻しが登録されました");
    expect((await orderOf(id)).materials.map((line) => String(line.issuedQuantity))).toEqual(["10", "80"]);
    await refused(turner, production.moveMaterialsAction, await materialInput(id, "RETURN", ["11"]), "出庫した数(10本)以下");
    await expectConsistent();
  });
});

it("完成を取り消すと、在庫と原価が戻り、記録を残したまま、もう一度完成にできる", async () => {
  const id = await releasedPlan(shop.shaft, "40");
  const inspectionId = await inspected(id, "40");
  await send(planner, inspections.completeProductionAction, await completion(inspectionId, id));
  expect(String((await positionOf(shop.shaft)).onHand)).toBe("40");
  await refused(planner, production.cancelProductionOrderAction, { ...(await targetOf("productionOrder", id)), reason: "誤り" }, "製造を始める前だけ");
  await refused(planner, production.moveMaterialsAction, await materialInput(id, "ISSUE", ["1"]), "完成するまでの間だけ");

  await send(planner, inspections.cancelInspectionAction, { ...(await targetOf("inspection", inspectionId)), reason: "検査数の誤り" });
  expect([(await getProductionOrder(id))!.status, String((await positionOf(shop.shaft)).onHand)]).toEqual(["INSPECTION", "0"]);
  await expectConsistent();

  const again = await send(turner, inspections.createInspectionAction, await finalInspection(id, "40", "2"));
  await send(turner, inspections.requestInspectionApprovalAction, await targetOf("inspection", again.id));
  await send(planner, inspections.completeProductionAction, await completion(again.id, id));
  expect(String((await positionOf(shop.shaft)).onHand)).toBe("38");
  const costs = await db.productionCost.findMany({ where: { productionOrderId: id }, orderBy: { id: "asc" } });
  expect(costs.map((row) => [row.cancelledAt !== null, String(row.completedQuantity)])).toEqual([
    [true, "40"],
    [false, "38"],
  ]);
  await expectConsistent();
});
