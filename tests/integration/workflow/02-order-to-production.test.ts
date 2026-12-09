import { afterAll, beforeAll, expect, it } from "vitest";
import { listProgress } from "@/features/production-progress/queries";
import { progressListSchema } from "@/features/production-progress/schema";
import { getProductionOrder, listOpenOrderLines } from "@/features/production/queries";
import { listRequestsOf } from "@/features/purchase-requests/queries";
import { toIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { buyer, newCustomer, planner, sales, today } from "../../support/flows";
import { race, refused, send, submit } from "../../support/send";
import { auditOf, targetOf } from "../../support/versions";
import { type Workshop, calendar, newProduct, newWorker, newWorkshop, orderFor, stock } from "../../support/workshop";

/** シナリオ 2: 受注から、生産計画、部材の手配、製造指示まで */

const orders = await import("@/features/sales-orders/actions");
const production = await import("@/features/production/actions");
const requests = await import("@/features/purchase-requests/actions");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

const customer = await newCustomer();
let shop: Workshop;
beforeAll(async () => {
  shop = await newWorkshop();
  // 丸棒は 21 本必要なところに 10 本だけ、ボルトは十分にある
  await stock(shop.bar, "10");
  await stock(shop.bolt, "1000");
});

const planInput = (itemId: string, salesOrderLineId: string, quantity = "40") => ({
  itemId,
  salesOrderLineId,
  quantity,
  dueDate: addCalendarDays(today, 40),
  schedule: "FORWARD" as const,
  baseDate: calendar.shift(today, 10),
  priority: "NORMAL" as const,
  departmentId: "",
  managerId: "",
  notes: "",
});
const openLine = async (lineId: string) => (await listOpenOrderLines()).find((line) => line.id === lineId);

it("受注から計画を作り、部品構成から部材を計算し、足りない分だけ購買を依頼して、製造を指示する", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "40", "2500"]]);
  const lineId = order.lineIds[0]!;
  expect(String((await openLine(lineId))!.unplanned)).toBe("40");

  // 登録する前に、部材がそろうかどうかが分かる。丸棒は 40 × 0.5 × 1.05 = 21 本、ボルトは 160 個
  const input = planInput(shop.shaft, lineId);
  const preview = await send(planner, production.previewProductionPlanAction, { values: input });
  const summary = preview.materials.map((row) => [row.itemId, row.required, row.onHand, row.shortage, row.status]);
  expect(summary).toEqual([
    [shop.bar, "21", "10", "11", "SHORT"],
    [shop.bolt, "160", "1000", "0", "STOCK"],
  ]);
  await refused(sales, production.createProductionOrderAction, input, "権限がありません");

  const { id } = await send(planner, production.createProductionOrderAction, input);
  const plan = (await getProductionOrder(id))!;
  expect(plan).toMatchObject({ status: "PLANNED", salesOrderLineId: lineId });
  expect(plan.materials.map((line) => [line.itemId, String(line.requiredQuantity)])).toEqual([
    [shop.bar, "21"],
    [shop.bolt, "160"],
  ]);
  // 材料 21 × 500 + 160 × 20、旋盤 30 + 40 × 2 = 110 分、仕上げ 40 分
  expect(
    [plan.plannedMaterialCost, plan.plannedLaborCost, plan.plannedOverheadCost, plan.plannedOutsourcingCost].map(String),
  ).toEqual(["13700", "7100", "2600", "0"]);
  // 日程は、基準日から工程の順に、休日を除いて割り付ける
  const days = plan.operations.map((row) => [toIsoDate(row.plannedStart), toIsoDate(row.plannedEnd)]);
  expect(days[0]![0]).toBe(input.baseDate);
  expect(days.flat().every((date) => calendar.isWorking(date))).toBe(true);
  expect(days[1]![0]! >= days[0]![1]!).toBe(true);
  expect(String((await openLine(lineId))!.unplanned)).toBe("0");

  // 足りない 11 本を、発注単位の 10 本にそろえて依頼する。足りているボルトは依頼しない
  const target = await targetOf("productionOrder", id);
  const { href } = await send(planner, requests.requestShortagesAction, target);
  const [request] = await listRequestsOf(id);
  expect(href).toBe(`/purchase-requests/${request!.id}`);
  const detail = await db.purchaseRequest.findUniqueOrThrow({ where: { id: request!.id }, include: { lines: true } });
  expect(detail).toMatchObject({ source: "PRODUCTION", status: "DRAFT", productionOrderId: id });
  expect(detail.lines.map((line) => [line.itemId, String(line.quantity), String(line.amount), line.supplierId])).toEqual([
    [shop.bar, "20", "10000", shop.barSupplier.id],
  ]);
  // 依頼した分は入荷の予定に数えるため、もう一度は依頼できない
  await refused(planner, requests.requestShortagesAction, target, "足りない部材はありません");

  // 担当を決めて、製造を指示する
  const operator = await newWorker("試験 一郎");
  const manager = await db.user.findUniqueOrThrow({ where: { id: planner.actor.id } });
  await send(planner, production.assignProductionOrderAction, {
    ...target,
    values: {
      departmentId: "",
      managerId: manager.employeeId!,
      priority: "HIGH",
      notes: "図面の改訂 B で加工する",
      operations: plan.operations.map((row) => ({ operationId: row.id, assigneeId: operator.employeeId, notes: "" })),
    },
  });
  await refused(planner, production.releaseProductionOrderAction, target, "ほかの利用者がこのデータを更新しました");
  await refused(sales, production.releaseProductionOrderAction, await targetOf("productionOrder", id), "権限がありません");
  await send(planner, production.releaseProductionOrderAction, await targetOf("productionOrder", id));
  const released = (await getProductionOrder(id))!;
  expect(released).toMatchObject({ status: "RELEASED", priority: "HIGH" });
  expect(released.operations.map((row) => row.assigneeId)).toEqual([operator.employeeId, operator.employeeId]);
  await refused(planner, production.releaseProductionOrderAction, await targetOf("productionOrder", id), "計画");

  // 現場の進捗の一覧に、0% として載る
  const { rows } = await listProgress(progressListSchema.parse({ q: released.number }), today, calendar);
  expect(rows.map((row) => [row.id, row.actual])).toEqual([[id, 0]]);
  expect(await auditOf(id)).toHaveLength(3);
  await expectConsistent();
});

it("同じ受注の明細を、2 人が同時に計画しても、必要な数しか計画しない", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
  const input = planInput(shop.shaft, order.lineIds[0]!, "10");
  const { done, reasons } = await race(...[1, 2].map(() => submit(planner, production.createProductionOrderAction, input)));
  expect(done).toHaveLength(1);
  expect(reasons[0]).toContain("必要な数をすでに計画しています");
  expect(await db.productionOrder.count({ where: { salesOrderLineId: order.lineIds[0]! } })).toBe(1);

  // 計画がある受注は取り消せない。計画を取り消せば、計画し直せる
  await refused(sales, orders.cancelSalesOrderAction, { ...(await targetOf("salesOrder", order.orderId)), reason: "中止" }, "計画");
  await send(planner, production.cancelProductionOrderAction, { ...(await targetOf("productionOrder", done[0]!.id)), reason: "日程の見直し" });
  await send(planner, production.createProductionOrderAction, input);
  expect(String((await openLine(order.lineIds[0]!))!.unplanned)).toBe("0");
  await expectConsistent();
});

it("足りない分の購買を、2 人が同時に依頼しても、1 回だけ依頼する", async () => {
  const { id } = await send(planner, production.createProductionOrderAction, planInput(shop.shaft, "", "100"));
  const target = await targetOf("productionOrder", id);
  const { done, reasons } = await race(
    submit(planner, requests.requestShortagesAction, target),
    submit(buyer, requests.requestShortagesAction, target),
  );
  expect(done).toHaveLength(1);
  expect(reasons).toHaveLength(1);
  expect(await listRequestsOf(id)).toHaveLength(1);
  await send(planner, production.cancelProductionOrderAction, { ...target, reason: "試験の後始末" });
  await refused(planner, requests.requestShortagesAction, await targetOf("productionOrder", id), "完成か取消のあとは");
  // 製造指示を取り消すと、そのために出した、まだ発注していない購買依頼も取り消す
  const [request] = await listRequestsOf(id);
  expect(request).toMatchObject({ status: "CANCELLED" });
  expect(request!.closeReason).toContain("試験の後始末");
  await expectConsistent();
});

it("確定していない受注、ほかの製品、工程のない製品、端数の数量は計画できない", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "5", "2500"]]);
  const lineId = order.lineIds[0]!;
  const other = await newProduct("工程を決めていない製品");
  await refused(planner, production.createProductionOrderAction, planInput(other, lineId, "5"), "受注と異なる製品");
  await refused(planner, production.createProductionOrderAction, planInput(other, "", "5"), "工程が登録されていません");
  // 不良を見込んで多めに作れるのは、残りの 1 割まで。それより多い分は在庫用の計画にする
  await refused(planner, production.createProductionOrderAction, planInput(shop.shaft, lineId, "7"), "6 までにしてください", "quantity");
  for (const quantity of ["0", "-1", "1.5"]) {
    await refused(planner, production.createProductionOrderAction, planInput(shop.shaft, lineId, quantity), "入力してください", "quantity");
  }
  await send(sales, orders.reopenSalesOrderAction, { ...(await targetOf("salesOrder", order.orderId)), reason: "数量の見直し" });
  await refused(planner, production.createProductionOrderAction, planInput(shop.shaft, lineId, "5"), "確定");
  expect(await db.productionOrder.count({ where: { salesOrderLineId: lineId } })).toBe(0);
  await expectConsistent();
});
