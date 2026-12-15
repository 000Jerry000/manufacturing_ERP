import { afterAll, describe, expect, it } from "vitest";
import { loadCalendar } from "@/features/calendar/service";
import { cancelGoodsReceipt } from "@/features/goods-receipts/service";
import { adjustStock, transferStock, warehouseLifecycle } from "@/features/inventory/service";
import { applyProgress } from "@/features/production/progress";
import * as production from "@/features/production/service";
import * as purchasing from "@/features/purchase-orders/service";
import * as orders from "@/features/sales-orders/service";
import { toIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  approve,
  buyer,
  confirmedOrder,
  management,
  materialWarehouse,
  orderMaterial,
  planner,
  planTarget,
  positionOf,
  purchaseTarget,
  receiptTarget,
  receive,
  releasedPlan,
  sales,
  secondWarehouse,
  today,
  warehouse,
} from "../support/flows";

afterAll(() => db.$disconnect());

describe("受注から材料の入庫まで", () => {
  it("不足した材料を発注し、入荷すると在庫と評価単価が変わり、取り消すと元に戻る", async () => {
    const material = await itemByCode("M00005");
    const before = await positionOf(material.id);
    const { orderId, lineId, itemId } = await confirmedOrder("P00002", "C0002", "200");
    const planId = await releasedPlan(itemId, "200", lineId);

    // 200 個 × 0.315m × 1.05 = 66.15m
    const short = await positionOf(material.id);
    expect(short.allocated.sub(before.allocated).toString()).toBe("66.15");
    expect(short.shortage.gt(0)).toBe(true);
    expect(short.needDate).not.toBeNull();

    // 生産を計画した受注は、計画を取り消すまで取り消せない
    const order = await db.salesOrder.findUniqueOrThrow({ where: { id: orderId } });
    await expect(orders.cancelSalesOrder(sales, { id: orderId, version: order.version }, "誤り")).rejects.toThrow();

    const created = await orderMaterial(material.id, "80");
    const draft = await db.purchaseOrder.findUniqueOrThrow({
      where: { id: created.id },
      include: { lines: true, supplier: true },
    });
    expect(draft.supplier.code).toBe("S0001");
    expect(draft.lines[0]!.unitPrice.toString()).toBe("2780");
    expect((await positionOf(material.id)).onOrder.sub(before.onOrder).toString()).toBe("80");

    // 申請した本人は承認できず、承認前には入荷できない
    await expect(receive(draft.id, "80")).rejects.toThrow("発注済の発注だけ");
    await purchasing.requestPurchaseOrderApproval(buyer, await purchaseTarget(draft.id));
    await expect(purchasing.approvePurchaseOrder(buyer, await purchaseTarget(draft.id))).rejects.toThrow(
      "自分が申請したもの",
    );
    await purchasing.approvePurchaseOrder(management, await purchaseTarget(draft.id));

    // 返品した分は発注残に残る
    const first = await receive(draft.id, "40", "4");
    expect((await positionOf(material.id)).onHand.sub(before.onHand).toString()).toBe("36");
    expect((await positionOf(material.id)).onOrder.sub(before.onOrder).toString()).toBe("44");
    await expect(receive(draft.id, "45")).rejects.toThrow("発注残(44m)を超えています");
    await receive(draft.id, "44");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("COMPLETED");

    await cancelGoodsReceipt(warehouse, await receiptTarget(first.id), "数え間違い");
    const reopened = await db.purchaseOrder.findUniqueOrThrow({ where: { id: draft.id }, include: { lines: true } });
    expect(reopened.status).toBe("ORDERED");
    expect(reopened.lines[0]!.receivedQuantity.toString()).toBe("44");
    const after = await positionOf(material.id);
    expect(after.onHand.sub(before.onHand).toString()).toBe("44");
    expect(after.unitCost.toString()).toBe("2780");
    await expect(
      cancelGoodsReceipt(warehouse, await receiptTarget(first.id), "二重の取消"),
    ).rejects.toThrow("既に取り消しています");

    await production.cancelProductionOrder(planner, await planTarget(planId), "試験の終了");
    expect((await positionOf(material.id)).allocated.toString()).toBe(before.allocated.toString());
  });

  it("在庫数は、台帳の合計、倉庫ごとの残高、品目の合計で一致する", async () => {
    const rows = await db.$queryRaw<{ code: string; difference: string }[]>`
      SELECT i.code, (s.quantity - m.quantity)::text AS difference
      FROM item_stocks s
      JOIN items i ON i.id = s.item_id
      JOIN (SELECT item_id, SUM(quantity) AS quantity FROM stock_movements GROUP BY item_id) m ON m.item_id = s.item_id
      JOIN (SELECT item_id, SUM(quantity) AS quantity FROM stock_balances GROUP BY item_id) b ON b.item_id = s.item_id
      WHERE s.quantity <> m.quantity OR s.quantity <> b.quantity`;
    expect(rows).toEqual([]);
  });
});

describe("在庫の入出庫", () => {
  const adjust = (itemId: string, direction: "IN" | "OUT", quantity: string) =>
    adjustStock(warehouse, {
      itemId,
      warehouseId: materialWarehouse.id,
      direction,
      quantity,
      movedOn: today,
      reason: "試験",
    });

  it("異なる単価で入荷すると、移動平均で評価する", async () => {
    const material = await itemByCode("M00038");
    const before = await positionOf(material.id);
    const price = before.unitCost.mul(2).toString();
    const quantity = before.onHand.toString();
    const { id } = await purchasing.createPurchaseOrder(buyer, {
      type: "MATERIAL",
      supplierId: (await db.supplier.findUniqueOrThrow({ where: { code: "S0005" } })).id,
      orderDate: today,
      productionOrderId: null,
      deliveryPlace: "",
      suppliedItems: "",
      workInstructions: "",
      notes: "",
      internalNotes: "",
      lines: [
        {
          itemId: material.id,
          operationId: null,
          requestLineId: null,
          name: "",
          specification: "",
          quantity,
          unit: material.unit as "個",
          unitPrice: price,
          taxRate: 10,
          dueDate: today,
          notes: "",
        },
      ],
    });
    await approve(id);
    await receive(id, quantity);
    // 同じ数を 2 倍の単価で入荷したので、平均は 1.5 倍になる
    expect((await positionOf(material.id)).unitCost.toString()).toBe(before.unitCost.mul("1.5").toString());
  });

  it("在庫より多い出庫と、単位に合わない端数を受け付けない", async () => {
    const material = await itemByCode("M00032");
    const { onHand } = await positionOf(material.id);
    await expect(adjust(material.id, "OUT", onHand.add(1).toString())).rejects.toThrow("在庫が不足しています");
    await expect(adjust(material.id, "OUT", "1.5")).rejects.toThrow("整数で入力してください");
    expect((await positionOf(material.id)).onHand.toString()).toBe(onHand.toString());
  });

  it("同時に出庫しても、在庫がマイナスにならない", async () => {
    const material = await itemByCode("M00033");
    const { onHand } = await positionOf(material.id);
    const each = onHand.div(2).floor().add(1).toString();
    const results = await Promise.allSettled([
      adjust(material.id, "OUT", each),
      adjust(material.id, "OUT", each),
      adjust(material.id, "OUT", each),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await positionOf(material.id)).onHand.toString()).toBe(onHand.sub(each).toString());
  });

  it("倉庫間で移動しても合計は変わらず、在庫のある倉庫は停止できない", async () => {
    const material = await itemByCode("M00001");
    const before = await positionOf(material.id);
    await transferStock(warehouse, {
      itemId: material.id,
      fromWarehouseId: materialWarehouse.id,
      toWarehouseId: secondWarehouse.id,
      quantity: "4",
      movedOn: today,
      reason: "置き場の整理",
    });
    const after = await positionOf(material.id);
    expect(after.onHand.toString()).toBe(before.onHand.toString());
    expect(after.unitCost.toString()).toBe(before.unitCost.toString());
    await expect(warehouseLifecycle.setActive(warehouse, secondWarehouse.id, false)).rejects.toThrow(
      "在庫が残っている倉庫",
    );
  });

  it("台帳の記録は、変更も削除もできない", async () => {
    const row = await db.stockMovement.findFirstOrThrow();
    await expect(db.stockMovement.update({ where: { id: row.id }, data: { quantity: 1 } })).rejects.toThrow();
    await expect(db.stockMovement.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});

describe("外注工程", () => {
  it("納期は計画の日にし、発注が遅れたときは外注の日数がかかる日まで延ばす", async () => {
    const product = await itemByCode("P00008");
    const calendar = await loadCalendar(db);
    const orderFor = async ({ isLate }: { isLate: boolean }) => {
      const planId = await releasedPlan(product.id, "20");
      const operation = await db.productionOrderOperation.findFirstOrThrow({
        where: { productionOrderId: planId, isOutsourced: true },
      });
      const { id } = await purchasing.orderOperation(
        { ...buyer, now: isLate ? operation.plannedEnd : undefined },
        operation.id,
      );
      const line = await db.purchaseOrderLine.findFirstOrThrow({ where: { purchaseOrderId: id } });
      return { dueDate: toIsoDate(line.dueDate), operation };
    };

    const early = await orderFor({ isLate: false });
    expect(early.dueDate).toBe(toIsoDate(early.operation.plannedEnd));
    // 終わる予定の日になってから発注した場合
    const late = await orderFor({ isLate: true });
    expect(late.operation.plannedDays).toBeGreaterThan(0);
    expect(late.dueDate).toBe(calendar.shift(toIsoDate(late.operation.plannedEnd), late.operation.plannedDays));
  });

  it("前の工程の良品数まで入荷でき、打ち切ると残りを不良として次の工程へ進む", async () => {
    const product = await itemByCode("P00008");
    const planId = await releasedPlan(product.id, "20");
    const operations = () =>
      db.productionOrderOperation.findMany({ where: { productionOrderId: planId }, orderBy: { sequence: "asc" } });
    const [machining, plating] = await operations();
    const progress = (operationId: string, good: string, defect: string, status?: "COMPLETED") =>
      db.$transaction((tx) => applyProgress(tx, planner, planId, { operationId, good, defect, status }));

    const order = await purchasing.orderOperation(buyer, plating!.id);
    await expect(purchasing.orderOperation(buyer, plating!.id)).rejects.toThrow("手配しています");
    await approve(order.id);
    await expect(receive(order.id, "5")).rejects.toThrow("前の工程「マシニング加工」の良品数(0個)を超えます");
    // 外注へ発注した指示書は、発注を取り消すまで取り消せない
    await expect(production.cancelProductionOrder(planner, await planTarget(planId), "試験")).rejects.toThrow(
      "外注の発注",
    );

    await progress(machining!.id, "19", "1", "COMPLETED");
    expect((await db.productionOrder.findUniqueOrThrow({ where: { id: planId } })).status).toBe("IN_PROGRESS");
    const receipt = await receive(order.id, "17");
    await purchasing.closePurchaseOrder(buyer, await purchaseTarget(order.id), "2個は先方で破損");
    let [, current, finishing] = await operations();
    expect(current).toMatchObject({ status: "COMPLETED" });
    expect([current!.goodQuantity.toString(), current!.defectQuantity.toString()]).toEqual(["17", "2"]);

    // 次の工程で使った分は、入荷を取り消せない
    await progress(finishing!.id, "17", "0", "COMPLETED");
    expect((await db.productionOrder.findUniqueOrThrow({ where: { id: planId } })).status).toBe("INSPECTION");
    await expect(cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "誤り")).rejects.toThrow(
      "次の工程「仕上げ・洗浄」",
    );
    await db.$transaction((tx) =>
      applyProgress(tx, planner, planId, { operationId: finishing!.id, good: "-17", defect: 0, status: "PENDING" }),
    );
    await cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "誤り");
    // 打ち切った発注を発注済に戻したことと、取り消した打ち切りの理由を残す
    const reopened = await db.auditLog.findFirstOrThrow({
      where: { entityType: "purchaseOrder", entityId: order.id },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    });
    expect(reopened.summary).toContain("発注済に戻しました");
    expect(JSON.stringify(reopened.changes)).toContain("2個は先方で破損");
    [, current, finishing] = await operations();
    expect(current).toMatchObject({ status: "PENDING" });
    expect(current!.defectQuantity.toString()).toBe("0");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("ORDERED");
    expect((await db.productionOrder.findUniqueOrThrow({ where: { id: planId } })).status).toBe("IN_PROGRESS");
  });
});

describe("過去の日時での処理", () => {
  it("監査ログと台帳に、指定した日時を残す", async () => {
    const now = new Date("2026-07-01T01:00:00Z");
    const material = await itemByCode("M00002");
    await adjustStock(
      { ...warehouse, now },
      {
        itemId: material.id,
        warehouseId: materialWarehouse.id,
        direction: "IN",
        quantity: "4",
        movedOn: "2026-07-01",
        reason: "過去の記録",
      },
    );
    const audit = await db.auditLog.findFirstOrThrow({
      where: { entityType: "stock", entityId: material.id, actorId: warehouse.actor.id },
      orderBy: { occurredAt: "asc" },
    });
    expect(audit.occurredAt).toEqual(now);
    const movement = await db.stockMovement.findFirstOrThrow({ where: { reason: "過去の記録" } });
    expect(movement.createdAt).toEqual(now);
  });
});
