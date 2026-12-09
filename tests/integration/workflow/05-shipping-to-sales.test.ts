import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderFlow } from "@/features/sales-orders/flow";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { listSalesOfOrder } from "@/features/sales/queries";
import { listShippableLines } from "@/features/shipments/queries";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { accounting, newCustomer, planner, positionOf, sales, shipmentInput, today, warehouse } from "../../support/flows";
import { race, refused, send, signedIn, submit } from "../../support/send";
import { make } from "../../support/shopfloor";
import { auditOf, targetOf } from "../../support/versions";
import { type Workshop, newProduct, newWorkshop, orderFor, stock } from "../../support/workshop";

/** シナリオ 5: 出荷と、得意先ごとの基準による売上の計上 */

const shipments = await import("@/features/shipments/actions");
const salesActions = await import("@/features/sales/actions");
const { GET: deliveryPdf } = await import("@/app/(app)/shipments/[id]/pdf/route");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

const customer = await newCustomer();
let shop: Workshop;
beforeAll(async () => {
  shop = await newWorkshop();
  await stock(shop.bar, "1000");
  await stock(shop.bolt, "9000");
});

type Order = Awaited<ReturnType<typeof orderFor>>;
const onHand = async (itemId: string) => String((await positionOf(itemId)).onHand);
const stateOf = async (order: Order) => {
  const row = (await getSalesOrder(order.orderId))!;
  return [row.status, ...row.lines.map((line) => String(line.shippedQuantity))];
};
const salesOf = async (shipmentId: string) =>
  (await db.sale.findMany({ where: { shipmentId }, orderBy: { id: "asc" } })).map((row) => [row.amount, row.cost].map(String));
const waiting = async (order: Order) => (await listShippableLines()).find((line) => line.id === order.lineIds[0]);
const flowOf = async (order: Order) =>
  Object.fromEntries(
    orderFlow((await getSalesOrder(order.orderId))!, await listSalesOfOrder(order.orderId)).map((step) => [step.label, step.state]),
  );

it("完成した受注を 2 回に分けて出荷すると、完成品の在庫が減り、出荷ごとに売上を計上する", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "40", "2500"]]);
  expect((await waiting(order))!.isReady).toBe(false);
  await make(shop.shaft, "40", order.lineIds[0]!);
  expect((await waiting(order))!.isReady).toBe(true);
  expect(await flowOf(order)).toMatchObject({ 生産: "done", 出荷: "waiting", 売上: "waiting" });

  await refused(sales, shipments.createShipmentAction, await shipmentInput(order, ["25"]), "権限がありません");
  const first = await send(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["25"]));
  // 25 × 2,500 円。原価は、標準原価 600 円で入庫した在庫の評価額
  expect(await salesOf(first.id)).toEqual([["62500", "15000"]]);
  expect([await stateOf(order), await onHand(shop.shaft)]).toEqual([["CONFIRMED", "25"], "15"]);
  expect(await flowOf(order)).toMatchObject({ 出荷: "active", 売上: "active", 請求: "waiting" });

  await refused(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["16"]), "受注残(15個)を超えています");
  const second = await send(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["15"]));
  expect(await salesOf(second.id)).toEqual([["37500", "9000"]]);
  expect([await stateOf(order), await onHand(shop.shaft)]).toEqual([["COMPLETED", "40"], "0"]);
  expect(await flowOf(order)).toMatchObject({ 出荷: "done", 売上: "done", 請求: "waiting" });
  expect(await waiting(order)).toBeUndefined();
  await refused(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["1"]), "確定した受注だけ");

  const pdf = await signedIn(warehouse, () =>
    deliveryPdf(new Request(`http://localhost/shipments/${first.id}/pdf`), { params: Promise.resolve({ id: first.id }) }),
  );
  expect(pdf.status).toBe(200);
  const movements = await db.stockMovement.findMany({
    where: { shipmentLine: { shipment: { salesOrderId: order.orderId } } },
    orderBy: { id: "asc" },
  });
  expect(movements.map((row) => [row.type, String(row.quantity), String(row.balanceAfter)])).toEqual([
    ["SHIPMENT", "-25", "15"],
    ["SHIPMENT", "-15", "0"],
  ]);
  expect((await auditOf(first.id))[0]).toContain("出荷");
  await expectConsistent();
});

it("検収基準の得意先では、出荷しても売上にならず、検収した日に 1 回だけ計上する", async () => {
  const accepting = await newCustomer({ salesRecognition: "ACCEPTANCE" });
  const product = await newProduct("検収する製品");
  await stock(product, "10");
  const order = await orderFor(accepting.id, [[product, "10", "1000"]]);
  const shipment = await send(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["10"]));
  expect([await salesOf(shipment.id), await onHand(product)]).toEqual([[], "0"]);
  expect(await flowOf(order)).toMatchObject({ 出荷: "done", 売上: "active" });

  const accept = { ...(await targetOf("shipment", shipment.id)), acceptedOn: today };
  await refused(warehouse, salesActions.acceptShipmentAction, accept, "権限がありません");
  const { done } = await race(...[1, 2].map(() => submit(accounting, salesActions.acceptShipmentAction, accept)));
  expect(done).toHaveLength(1);
  expect(await salesOf(shipment.id)).toEqual([["10000", "6000"]]);
  expect(await flowOf(order)).toMatchObject({ 売上: "done" });
  await expectConsistent();
});

it("出荷を取り消すと、在庫と受注残が戻り、売上は赤伝で打ち消す", async () => {
  const product = await newProduct("送り先を誤った製品");
  await stock(product, "10");
  const order = await orderFor(customer.id, [[product, "10", "1000"]]);
  const shipment = await send(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["10"]));
  const cancel = { ...(await targetOf("shipment", shipment.id)), reason: "送り先の誤り" };
  const { done } = await race(...[1, 2].map(() => submit(warehouse, shipments.cancelShipmentAction, cancel)));
  expect(done).toHaveLength(1);
  expect([await stateOf(order), await onHand(product)]).toEqual([["CONFIRMED", "0"], "10"]);
  expect(await salesOf(shipment.id)).toEqual([
    ["10000", "6000"],
    ["-10000", "-6000"],
  ]);
  await expectConsistent();
});

describe("在庫の取り合い", () => {
  it("別々の受注を同時に出荷しても、在庫より多くは出荷しない", async () => {
    const product = await newProduct("取り合いになる製品");
    await stock(product, "10");
    const orders = [];
    for (let index = 0; index < 4; index += 1) orders.push(await orderFor(customer.id, [[product, "6", "1000"]]));
    const inputs = await Promise.all(orders.map((order) => shipmentInput(order, ["6"])));
    const { done, reasons } = await race(...inputs.map((input) => submit(warehouse, shipments.createShipmentAction, input)));
    expect(done).toHaveLength(1);
    expect(reasons).toEqual(Array(3).fill(expect.stringContaining("在庫が不足しています")));
    expect(await onHand(product)).toBe("4");
    expect(await db.sale.count({ where: { salesOrderId: { in: orders.map((order) => order.orderId) } } })).toBe(1);
    await expectConsistent();
  });

  it("同じ出荷を 2 人が同時に登録しても、1 回だけ出荷する", async () => {
    const product = await newProduct("分けて送る製品");
    await stock(product, "20");
    const order = await orderFor(customer.id, [[product, "20", "1000"]]);
    const input = await shipmentInput(order, ["5"]);
    const { done, reasons } = await race(...[1, 2, 3].map(() => submit(warehouse, shipments.createShipmentAction, input)));
    expect(done).toHaveLength(1);
    expect(reasons).toEqual(Array(2).fill(expect.stringContaining("ほかの利用者がこのデータを更新しました")));
    expect([await stateOf(order), await onHand(product)]).toEqual([["CONFIRMED", "5"], "15"]);
    await expectConsistent();
  });

  it("ほかの受注のために製造した分は、理由がなければ出荷できず、出荷したときは関係者に知らせる", async () => {
    const own = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    await make(shop.shaft, "10", own.lineIds[0]!);
    const urgent = await orderFor(customer.id, [[shop.shaft, "4", "3000"]]);
    const line = (await waiting(urgent))!;
    expect([line.available, line.reserved, line.isReady].map(String)).toEqual(["0", "10", "false"]);
    expect((await waiting(own))!.isReady).toBe(true);

    const without = await shipmentInput(urgent, ["4"]);
    await refused(warehouse, shipments.createShipmentAction, without, "ほかの受注");
    expect(await onHand(shop.shaft)).toBe("10");

    const before = await db.notification.count({ where: { userId: planner.actor.id } });
    const reason = "得意先の生産ラインが止まっているため";
    const shipment = await send(warehouse, shipments.createShipmentAction, { ...without, reservedReason: reason });
    const [log] = await db.auditLog.findMany({ where: { entityId: shipment.id } });
    expect(JSON.stringify(log!.changes)).toContain(reason);
    const notices = await db.notification.findMany({ where: { userId: planner.actor.id }, orderBy: { id: "desc" } });
    expect(notices.length).toBeGreaterThan(before);
    expect(notices.some((row) => row.body.includes(reason))).toBe(true);

    // 譲った受注は 6 個しか出荷できず、足りない 4 個は、生産が必要な製品として表示する
    await refused(warehouse, shipments.createShipmentAction, await shipmentInput(own, ["10"]), "在庫が不足しています");
    expect(String((await positionOf(shop.shaft)).shortage)).toBe("4");
    await send(warehouse, shipments.createShipmentAction, await shipmentInput(own, ["6"]));
    await make(shop.shaft, "4");
    await send(warehouse, shipments.createShipmentAction, await shipmentInput(own, ["4"]));
    expect([await stateOf(own), await onHand(shop.shaft)]).toEqual([["COMPLETED", "10"], "0"]);
    await expectConsistent();
  });
});

it("先の日付、受注日より前、数の誤り、確定していない受注の出荷を断る", async () => {
  const product = await newProduct("出荷しない製品");
  await stock(product, "10");
  const order = await orderFor(customer.id, [[product, "10", "1000"]]);
  const input = await shipmentInput(order, ["5"]);
  const line = input.lines[0]!;
  for (const [values, reason, field] of [
    [{ shippedOn: addCalendarDays(today, 1) }, "今日までの日付", "shippedOn"],
    [{ shippedOn: addCalendarDays(today, -1) }, "受注日以降", "shippedOn"],
    [{ lines: [{ ...line, quantity: "-5" }] }, "入力してください", "lines.0.quantity"],
    [{ lines: [{ ...line, quantity: "2.5" }] }, "整数で入力", "lines.0.quantity"],
    [{ lines: [{ ...line, quantity: "" }] }, "出荷する明細の数", "lines"],
  ] as const) {
    await refused(warehouse, shipments.createShipmentAction, { ...input, ...values, lines: values.lines ?? input.lines } as never, reason, field);
  }
  expect([await stateOf(order), await onHand(product)]).toEqual([["CONFIRMED", "0"], "10"]);
  expect(await db.shipment.count({ where: { salesOrderId: order.orderId } })).toBe(0);
  await expectConsistent();
});
