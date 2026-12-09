import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listOpenOrderLines } from "@/features/production/queries";
import { createProductionOrder } from "@/features/production/service";
import { getSuggestions } from "@/features/replenishment/queries";
import { salesOrderFormProps } from "@/features/sales-orders/form-values";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { buyer, newCustomer, planInput, planner, positionOf, releasedPlan, sales, shipmentInput, today, warehouse } from "../../support/flows";
import { race, refused, send, submit } from "../../support/send";
import { make, moveAll, orderOf, record } from "../../support/shopfloor";
import { targetOf } from "../../support/versions";
import { type Workshop, newWorkshop, orderFor, stock } from "../../support/workshop";

/** 途中で内容が変わったときに、あとの部門の伝票とつじつまが合うこと */

const orders = await import("@/features/sales-orders/actions");
const production = await import("@/features/production/actions");
const purchasing = await import("@/features/purchase-orders/actions");
const requests = await import("@/features/purchase-requests/actions");
const shipments = await import("@/features/shipments/actions");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

const customer = await newCustomer();
let shop: Workshop;
beforeAll(async () => {
  shop = await newWorkshop();
  await stock(shop.bar, "1000");
  await stock(shop.bolt, "9000");
});

const cancelOrder = async (id: string) => ({ ...(await targetOf("salesOrder", id)), reason: "得意先の計画の中止" });
const unplanned = async (lineId: string) => String((await listOpenOrderLines()).find((line) => line.id === lineId)!.unplanned);

describe("受注の取消", () => {
  it("製造が終わっていれば取り消せて、完成品は、ほかの受注に出荷できる在庫として残る", async () => {
    const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    await make(shop.shaft, "10", order.lineIds[0]!);
    const next = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    await refused(warehouse, shipments.createShipmentAction, await shipmentInput(next, ["10"]), "ほかの受注");

    await send(sales, orders.cancelSalesOrderAction, await cancelOrder(order.orderId));
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: order.orderId }, orderBy: { occurredAt: "desc" } });
    expect(JSON.stringify(log.changes)).toContain("駆動軸 10個");
    expect(String((await positionOf(shop.shaft)).available)).toBe("10");
    await send(warehouse, shipments.createShipmentAction, await shipmentInput(next, ["10"]));
    expect((await getSalesOrder(next.orderId))!.status).toBe("COMPLETED");
    await expectConsistent();
  });

  it("製造の途中では取り消せず、製造を中止すると取り消せる。出荷したあとは取り消せない", async () => {
    const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    const plan = await releasedPlan(shop.shaft, "10", order.lineIds[0]!);
    await moveAll(plan, "ISSUE");
    await record((await orderOf(plan)).operations[0]!.id, { good: "5" });
    await refused(sales, orders.cancelSalesOrderAction, await cancelOrder(order.orderId), "進んでいるため、取り消せません");
    await send(planner, production.abortProductionOrderAction, { ...(await targetOf("productionOrder", plan)), reason: "受注の取消" });
    await send(sales, orders.cancelSalesOrderAction, await cancelOrder(order.orderId));

    const shipped = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    await make(shop.shaft, "10", shipped.lineIds[0]!);
    await send(warehouse, shipments.createShipmentAction, await shipmentInput(shipped, ["4"]));
    await refused(sales, orders.cancelSalesOrderAction, await cancelOrder(shipped.orderId), "既に出荷しているため");
    await send(warehouse, shipments.createShipmentAction, await shipmentInput(shipped, ["6"]));
    await expectConsistent();
  });

  it("同時に、受注の取消と出荷をしても、片方だけが通る", async () => {
    const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    await make(shop.shaft, "10", order.lineIds[0]!);
    const before = (await positionOf(shop.shaft)).onHand;
    const results = await Promise.all([
      submit(sales, orders.cancelSalesOrderAction, await cancelOrder(order.orderId)),
      submit(warehouse, shipments.createShipmentAction, await shipmentInput(order, ["10"])),
    ]);
    expect(results.filter((row) => row.ok)).toHaveLength(1);
    const { status } = (await getSalesOrder(order.orderId))!;
    const left = before.sub((await positionOf(shop.shaft)).onHand).toString();
    expect([status, left]).toEqual(status === "CANCELLED" ? ["CANCELLED", "0"] : ["COMPLETED", "10"]);
    await expectConsistent();
  });
});

describe("受注の変更", () => {
  it("未確定に戻して数量を変えても、取り消した計画から、元の受注をたどれる", async () => {
    const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
    const plan = await createProductionOrder(planner, planInput(shop.shaft, "10", order.lineIds[0]));
    const target = await targetOf("salesOrder", order.orderId);
    await refused(sales, orders.reopenSalesOrderAction, target, "先に生産管理で計画を取り消してください");
    await send(planner, production.cancelProductionOrderAction, { ...(await targetOf("productionOrder", plan.id)), reason: "数量の変更" });
    await send(sales, orders.reopenSalesOrderAction, target);

    const { defaultValues } = salesOrderFormProps((await getSalesOrder(order.orderId))!);
    const values = { ...defaultValues, lines: defaultValues.lines.map((line) => ({ ...line, quantity: "15" })) };
    await send(sales, orders.updateSalesOrderAction, { ...(await targetOf("salesOrder", order.orderId)), values });
    const line = (await getSalesOrder(order.orderId))!.lines[0]!;
    const linked = await db.productionOrder.findUniqueOrThrow({ where: { id: plan.id } });
    expect([linked.status, linked.salesOrderLineId]).toEqual(["CANCELLED", line.id]);
    await refused(sales, orders.removeSalesOrderAction, await targetOf("salesOrder", order.orderId), "記録が残っているため、削除できません");

    // 取り消した計画は数えず、新しい数量のすべてを、もう一度計画できる
    await send(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", order.orderId));
    expect(await unplanned(line.id)).toBe("15");
    await make(shop.shaft, "15", line.id);
    expect(await unplanned(line.id)).toBe("0");
    await expectConsistent();
  });
});

it("製造で不良が出た分だけ、同じ受注に追加の計画を作れる", async () => {
  const order = await orderFor(customer.id, [[shop.shaft, "10", "2500"]]);
  const lineId = order.lineIds[0]!;
  const plan = await releasedPlan(shop.shaft, "10", lineId);
  await expect(releasedPlan(shop.shaft, "1", lineId)).rejects.toThrow("必要な数をすでに計画しています");
  await record((await orderOf(plan)).operations[0]!.id, { good: "7", defect: "3", complete: true });
  expect(await unplanned(lineId)).toBe("3");
  await releasedPlan(shop.shaft, "3", lineId);
  expect(await unplanned(lineId)).toBe("0");
  await expectConsistent();
});

describe("手配の提案", () => {
  it("2 人が同じ提案を同時に手配しても、購買依頼か発注のどちらか 1 つだけになる", async () => {
    const short = await newWorkshop();
    await releasedPlan(short.shaft, "40");
    const [suggestion] = await getSuggestions(db, { today, itemIds: [short.bar] });
    expect(String(suggestion!.quantity)).toBe("30");
    const lines = [{ itemId: short.bar, quantity: "30" }];
    const { done, reasons } = await race<unknown>(
      submit(buyer, purchasing.orderShortagesAction, { lines }),
      submit(planner, requests.requestReorderAction, { lines }),
      submit(buyer, purchasing.orderShortagesAction, { lines }),
    );
    expect(done).toHaveLength(1);
    expect(reasons).toEqual(Array(2).fill(expect.stringContaining("既に手配されているか、在庫が足りています")));
    const position = await positionOf(short.bar);
    expect(String(position.onOrder.add(position.requested))).toBe("30");
    await expectConsistent();
  });

  it("発注は、材料の標準仕入先ごとに分け、標準単価と、届く見込みの日を入れる", async () => {
    const short = await newWorkshop();
    await releasedPlan(short.shaft, "40");
    await send(buyer, purchasing.orderShortagesAction, {
      lines: [
        { itemId: short.bar, quantity: "30" },
        { itemId: short.bolt, quantity: "200" },
      ],
    });
    const created = await db.purchaseOrderLine.findMany({
      where: { itemId: { in: [short.bar, short.bolt] } },
      include: { purchaseOrder: true },
    });
    const rows = created.map((line) => [line.itemId, line.purchaseOrder.supplierId, String(line.amount), line.purchaseOrder.status]);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        [short.bar, short.barSupplier.id, "15000", "DRAFT"],
        [short.bolt, short.boltSupplier.id, "4000", "DRAFT"],
      ]),
    );
    await expectConsistent();
  });
});
