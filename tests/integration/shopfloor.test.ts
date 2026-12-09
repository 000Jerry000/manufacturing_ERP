import { afterAll, describe, expect, it } from "vitest";
import { getActualCosts, getCostDetail } from "@/features/costs/queries";
import { cancelGoodsReceipt } from "@/features/goods-receipts/service";
import { inspectionSchema, judgeMeasurement } from "@/features/inspections/schema";
import * as inspections from "@/features/inspections/service";
import * as production from "@/features/production/service";
import { updateBom } from "@/features/products/bom-service";
import { listBomLines, listRoutingSteps } from "@/features/products/queries";
import { updateRouting } from "@/features/products/routing-service";
import { bomSchema, routingSchema } from "@/features/products/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { returnableInclude, returnableQuantityOf } from "@/features/purchase-returns/queries";
import * as purchaseReturns from "@/features/purchase-returns/service";
import { finishWorkSchema, workLogSchema } from "@/features/work-logs/schema";
import * as work from "@/features/work-logs/service";
import { totalCost } from "@/features/production/cost";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  approve,
  buyer,
  confirmedOrder,
  employeeIdOf,
  management,
  materialWarehouse,
  orderMaterial,
  planInput,
  planner,
  planTarget,
  positionOf,
  productWarehouse,
  receiptTarget,
  receive,
  releasedPlan,
  today,
  warehouse,
  workSlot,
} from "../support/flows";
import {
  approveInspection,
  createInspection,
  inspectionTarget,
  moveAll,
  orderOf,
  record,
  workTarget,
  worker,
} from "../support/shopfloor";

afterAll(() => db.$disconnect());

describe("製造から完成まで", () => {
  it("作業と検査を登録すると、完成品が入庫され、実際原価が集計される", async () => {
    const { lineId, itemId } = await confirmedOrder("P00012", "C0004", "100");
    const orderId = await releasedPlan(itemId, "100", lineId);
    const product = await itemByCode("P00012");
    const before = await positionOf(itemId);
    const [turning, finishing] = (await orderOf(orderId)).operations;

    // 始めた時刻と終えた時刻から、休憩を除いた時間を求める
    const nineOClock = new Date(Date.now() - 4 * 60 * 60 * 1000);
    const started = await work.startWork({ ...worker, now: nineOClock }, { operationId: turning!.id, workType: "SETUP" });
    expect((await orderOf(orderId)).status).toBe("IN_PROGRESS");
    await expect(work.startWork(worker, { operationId: turning!.id, workType: "RUN" })).rejects.toThrow(
      "作業中の記録があります",
    );
    const finish = (values: object) =>
      work.finishWork(
        { ...worker, now: new Date(nineOClock.getTime() + 100 * 60 * 1000) },
        finishWorkSchema.parse({
          ...started,
          breakMinutes: "10",
          goodQuantity: "",
          defectQuantity: "",
          defectCategoryId: "",
          complete: "NO",
          notes: "",
          ...values,
        }),
      );
    await expect(finish({ breakMinutes: "100" })).rejects.toThrow("より短くしてください");
    await finish({ goodQuantity: "40" });
    const log = await db.workLog.findUniqueOrThrow({ where: { id: started.id } });
    expect(log.minutes).toBe(90);

    // 前の工程の良品を超える数は登録できず、処理が終わるまで完了にできない
    await expect(record(finishing!.id, { good: "41" })).rejects.toThrow("前の工程");
    await expect(work.completeOperation(worker, { id: turning!.id })).rejects.toThrow("60個あります");
    await expect(record(finishing!.id, { good: "40", complete: true })).rejects.toThrow("前の工程");
    await record(turning!.id, { good: "58", defect: "2", minutes: 260, complete: true });
    await record(finishing!.id, { good: "98", minutes: 120, complete: true });
    expect((await orderOf(orderId)).status).toBe("INSPECTION");

    const final = { type: "FINAL", targetId: orderId, warehouseId: productWarehouse.id } as const;
    await expect(createInspection({ ...final, quantity: "100" })).rejects.toThrow("98個");
    const inspection = await createInspection({ ...final, quantity: "98", defect: "3" });
    await expect(createInspection({ ...final, quantity: "98" })).rejects.toThrow("既に登録されています");
    // 検査を登録したら、数量の元になる実績は変えられない
    await expect(work.reopenOperation(worker, { id: finishing!.id })).rejects.toThrow(inspection.number);

    // 使った部材を出庫するまで承認できず、登録した本人は承認できない
    await inspections.requestInspectionApproval(worker, await inspectionTarget(inspection.id));
    await expect(inspections.approveInspection(planner, await inspectionTarget(inspection.id))).rejects.toThrow(
      "出庫が登録されていません",
    );
    await moveAll(orderId, "ISSUE");
    await expect(inspections.approveInspection(worker, await inspectionTarget(inspection.id))).rejects.toThrow(
      "自分が申請したもの",
    );
    await inspections.approveInspection(planner, await inspectionTarget(inspection.id));

    const completed = await orderOf(orderId);
    expect(completed.status).toBe("COMPLETED");
    expect(completed.completedQuantity.toString()).toBe("95");
    const after = await positionOf(itemId);
    expect(after.onHand.sub(before.onHand).toString()).toBe("95");
    // 受注のために作った分は、出荷に引き当てる
    expect(after.allocated.sub(before.allocated).toString()).toBe("95");
    const movement = await db.stockMovement.findFirstOrThrow({ where: { productionOrderId: orderId, type: "PRODUCTION" } });
    expect(movement.unitCost.toString()).toBe(product.standardCost.toString());

    // 実際原価 = 出庫した部材の金額 + (90 + 260)分と 120 分の作業
    const cost = (await getActualCosts(db, [orderId])).get(orderId)!;
    const issued = await db.stockMovement.aggregate({
      where: { productionOrderId: orderId, type: "ISSUE" },
      _sum: { amount: true },
    });
    expect(cost.material.toString()).toBe(issued._sum.amount!.neg().toDecimalPlaces(0).toString());
    const labor = turning!.laborRate.mul(350).add(finishing!.laborRate.mul(120)).div(60).toDecimalPlaces(0);
    expect(cost.labor.toString()).toBe(labor.toString());
    expect(cost.outsourcing.toString()).toBe("0");

    // 完成と同時に原価が確定し、標準原価を変えても、確定したときの値と比べる
    const costsOf = () => db.productionCost.findMany({ where: { productionOrderId: orderId }, orderBy: { id: "asc" } });
    const [confirmed] = await costsOf();
    expect(confirmed).toMatchObject({ cancelledAt: null, confirmedById: planner.actor.id });
    expect(String(confirmed!.totalCost)).toBe(String(totalCost(cost)));
    expect(String(confirmed!.completedQuantity)).toBe("95");
    await db.item.update({ where: { id: itemId }, data: { standardCost: "1" } });
    const detail = (await getCostDetail(orderId))!;
    await db.item.update({ where: { id: itemId }, data: { standardCost: product.standardCost } });
    expect(String(detail.standardCost)).toBe(String(product.standardCost));
    await expect(work.cancelWork(worker, await workTarget(started.id), "誤り")).rejects.toThrow("完成するまでの間だけ");

    // 完成後は実績も部材も動かせず、検査を取り消すと入庫前に戻る
    await expect(record(finishing!.id, { minutes: 10 })).rejects.toThrow("完成するまでの間だけ");
    await expect(moveAll(orderId, "RETURN", "0.1")).rejects.toThrow("完成するまでの間だけ");
    await expect(
      inspections.cancelInspection(worker, await inspectionTarget(inspection.id), "誤り"),
    ).rejects.toThrow("承認できる人だけ");
    await inspections.cancelInspection(planner, await inspectionTarget(inspection.id), "数え間違い");
    expect((await orderOf(orderId)).status).toBe("INSPECTION");
    expect((await positionOf(itemId)).onHand.toString()).toBe(before.onHand.toString());
    expect((await costsOf())[0]!.cancelledAt).not.toBeNull();

    // もう一度完成すると、新しく確定する。取り消した原価も残る
    const again = await createInspection({ ...final, quantity: "98" });
    await record(finishing!.id, { minutes: 30 });
    await approveInspection(again.id);
    const [cancelled, latest] = await costsOf();
    expect(cancelled!.cancelledAt).not.toBeNull();
    expect(latest!.cancelledAt).toBeNull();
    expect(latest!.laborCost.gt(cancelled!.laborCost)).toBe(true);
    expect((await getActualCosts(db, [orderId])).get(orderId)!.labor.toString()).toBe(latest!.laborCost.toString());

    await inspections.cancelInspection(planner, await inspectionTarget(again.id), "再加工");
    await work.reopenOperation(worker, { id: finishing!.id });
    expect((await orderOf(orderId)).status).toBe("IN_PROGRESS");
  });

  it("製造指示は、計画したときの部品構成と工程の版を残す", async () => {
    const { id: itemId, version } = await itemByCode("P00012");
    const { id } = await production.createProductionOrder(planner, planInput(itemId, "10"));
    const planned = await db.productionOrder.findUniqueOrThrow({ where: { id }, include: { bom: true, routing: true } });
    expect(planned).toMatchObject({ bom: { revision: 1 }, routing: { isCurrent: true } });

    const lines = await listBomLines(itemId);
    const steps = await listRoutingSteps(itemId);
    const bomInput = (notes: string) =>
      bomSchema.parse({
        effectiveFrom: today,
        notes: "",
        lines: lines.map((line) => ({
          componentItemId: line.componentItemId,
          quantity: String(line.quantity),
          lossRate: String(line.lossRate),
          notes,
        })),
      });
    await updateBom(planner, itemId, version, bomInput("版の試験"));
    await updateRouting(
      planner,
      itemId,
      version + 1,
      routingSchema.parse({
        notes: "",
        steps: steps.map((step) => ({
          processId: step.processId,
          setupMinutes: String(step.setupMinutes),
          runMinutes: String(step.runMinutes),
          outsourceUnitPrice: String(step.outsourceUnitPrice),
          outsourceDays: String(step.outsourceDays),
          notes: "版の試験",
        })),
      }),
    );
    const row = await db.productionOrder.findUniqueOrThrow({
      where: { id },
      include: { bom: { include: { lines: true } }, routing: { include: { steps: true } } },
    });
    expect(row).toMatchObject({ bomId: planned.bomId, bom: { revision: 1 }, routing: { isCurrent: false } });
    expect(row.bom!.lines.map((line) => line.notes)).toEqual(lines.map((line) => line.notes));
    expect(row.routing!.steps).toHaveLength(steps.length);

    // 計画を作り直すと、いまの版になる
    await production.updateProductionOrder(planner, await planTarget(id), planInput(itemId, "10"));
    expect(
      await db.productionOrder.findUniqueOrThrow({ where: { id }, include: { bom: true, routing: true } }),
    ).toMatchObject({ bom: { revision: 2 }, routing: { isCurrent: true } });
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
  });

  it("余った部材を戻すと、出庫したときの単価で原価から除く", async () => {
    const { itemId } = await confirmedOrder("P00012", "C0004", "10");
    const orderId = await releasedPlan(itemId, "10");
    await moveAll(orderId, "ISSUE", "2");
    const spent = (await getActualCosts(db, [orderId])).get(orderId)!;
    await moveAll(orderId, "RETURN", "1");
    const halved = (await getActualCosts(db, [orderId])).get(orderId)!;
    expect(halved.material.mul(2).sub(spent.material).abs().lte(1)).toBe(true);
    await expect(moveAll(orderId, "RETURN", "1.5")).rejects.toThrow("以下で入力してください");

    // すべて戻して作業もなければ、製造を始める前の状態になる
    await moveAll(orderId, "RETURN", "1");
    expect((await orderOf(orderId)).status).toBe("RELEASED");
    expect((await getActualCosts(db, [orderId])).get(orderId)!.material.toString()).toBe("0");
    await production.cancelProductionOrder(planner, await planTarget(orderId), "試験の終了");
  });

  it("始めた製造を中止すると、原価は残り、受注はもう一度手配が必要になる", async () => {
    const { lineId, itemId } = await confirmedOrder("P00012", "C0004", "10");
    const orderId = await releasedPlan(itemId, "10", lineId);
    const [turning] = (await orderOf(orderId)).operations;
    await record(turning!.id, { good: "5" });
    await expect(production.cancelProductionOrder(planner, await planTarget(orderId), "中止")).rejects.toThrow(
      "製造を始める前だけ",
    );
    const { id: startedId } = await work.startWork(worker, { operationId: turning!.id, workType: "RUN" });
    await expect(production.abortProductionOrder(planner, await planTarget(orderId), "中止")).rejects.toThrow("作業中です");
    await work.cancelWork(worker, await workTarget(startedId), "誤り");
    await production.abortProductionOrder(planner, await planTarget(orderId), "設計変更");

    expect((await orderOf(orderId)).status).toBe("CANCELLED");
    const spent = totalCost((await getActualCosts(db, [orderId])).get(orderId)!);
    expect(spent.gt(0)).toBe(true);
    const confirmed = await db.productionCost.findFirstOrThrow({ where: { productionOrderId: orderId } });
    expect([confirmed.totalCost, confirmed.completedQuantity].map(String)).toEqual([String(spent), "0"]);
    const line = await db.salesOrderLine.findUniqueOrThrow({
      where: { id: lineId },
      include: { productionOrders: { where: { status: { not: "CANCELLED" } } } },
    });
    expect(line.productionOrders).toEqual([]);
  });
});

describe("作業実績", () => {
  it("作業者は自分の分だけを扱え、取り消すと工程の数量も戻る", async () => {
    const { itemId } = await confirmedOrder("P00012", "C0004", "20");
    const orderId = await releasedPlan(itemId, "20");
    const [turning, finishing] = (await orderOf(orderId)).operations;
    const plannerId = await employeeIdOf(planner);
    const input = workLogSchema.parse({
      operationId: turning!.id,
      employeeId: plannerId,
      workType: "RUN",
      ...(await workSlot(plannerId, 30)),
      goodQuantity: "10",
      defectQuantity: "",
      defectCategoryId: "",
      complete: "NO",
      notes: "",
    });
    await expect(work.recordWork(worker, input)).rejects.toThrow("ほかの社員");
    const byPlanner = await work.recordWork(planner, input);
    await expect(work.cancelWork(worker, await workTarget(byPlanner.id), "誤り")).rejects.toThrow("ほかの社員");

    const own = await record(turning!.id, { good: "4" });
    await record(finishing!.id, { good: "12" });
    // 次の工程で使った分より減らすことはできない
    await expect(work.cancelWork(worker, await workTarget(own.id), "誤り")).rejects.toThrow("12個を処理している");
    await record(turning!.id, { good: "6", complete: true }, planner);
    await expect(record(turning!.id, { good: "1" })).rejects.toThrow("時間だけを追加");
    await record(turning!.id, { minutes: 15 });
    expect((await orderOf(orderId)).operations[0]!.status).toBe("COMPLETED");

    // 数量のある実績を取り消すと、完了した工程も作業中に戻る
    await work.cancelWork(worker, await workTarget(own.id), "数え間違い");
    const [reopened] = (await orderOf(orderId)).operations;
    expect(reopened!.status).toBe("IN_PROGRESS");
    expect(reopened!.goodQuantity.toString()).toBe("16");
    await expect(work.cancelWork(worker, await workTarget(own.id), "二重")).rejects.toThrow("既に取り消しています");
  });

  it("終了の押し忘れは、長すぎる時間として受け付けない", async () => {
    const { itemId } = await confirmedOrder("P00012", "C0004", "5");
    const orderId = await releasedPlan(itemId, "5");
    const [turning] = (await orderOf(orderId)).operations;
    const yesterday = new Date(Date.now() - 20 * 60 * 60 * 1000);
    const started = await work.startWork({ ...worker, now: yesterday }, { operationId: turning!.id, workType: "SETUP" });
    const input = finishWorkSchema.parse({
      ...started,
      breakMinutes: "0",
      goodQuantity: "",
      defectQuantity: "",
      defectCategoryId: "",
      complete: "NO",
      notes: "",
    });
    await expect(work.finishWork(worker, input)).rejects.toThrow("16時間を超えています");
    await work.cancelWork(worker, await workTarget(started.id), "終了の押し忘れ");
    expect((await orderOf(orderId)).status).toBe("RELEASED");
  });
});

describe("品質検査", () => {
  it("工程内検査の不合格は、次の工程に進む数から除く", async () => {
    const { itemId } = await confirmedOrder("P00008", "C0005", "10");
    const orderId = await releasedPlan(itemId, "10");
    const [milling, coating] = (await orderOf(orderId)).operations;
    await record(milling!.id, { good: "10", minutes: 200, complete: true });
    const inspection = await createInspection({
      type: "IN_PROCESS",
      targetId: milling!.id,
      quantity: "10",
      defect: "2",
    });
    await approveInspection(inspection.id);
    const [inspected] = (await orderOf(orderId)).operations;
    expect([inspected!.goodQuantity.toString(), inspected!.defectQuantity.toString()]).toEqual(["8", "2"]);

    // 外注費は、入荷した分だけが実際原価になる
    const { id: purchaseId } = await purchasing.orderOperation(buyer, coating!.id);
    const ordered = await db.purchaseOrder.findUniqueOrThrow({ where: { id: purchaseId }, include: { lines: true } });
    expect(ordered.lines[0]!.quantity.toString()).toBe("8");
    await approve(purchaseId);
    expect((await getActualCosts(db, [orderId])).get(orderId)!.outsourcing.toString()).toBe("0");
    await receive(purchaseId, "8");
    const cost = (await getActualCosts(db, [orderId])).get(orderId)!;
    expect(cost.outsourcing.toString()).toBe(ordered.lines[0]!.unitPrice.mul(8).toString());
    await expect(
      inspections.cancelInspection(planner, await inspectionTarget(inspection.id), "誤り"),
    ).rejects.toThrow("完了しているため、良品を追加できません");
  });

  it("受入検査の不合格は在庫から除き、検査がある入荷は取り消せない", async () => {
    const material = await itemByCode("M00015");
    const created = await orderMaterial(material.id, "20");
    await approve(created.id);
    const receipt = await receive(created.id, "20");
    const line = await db.goodsReceiptLine.findFirstOrThrow({ where: { goodsReceiptId: receipt.id } });
    const before = await positionOf(material.id);
    const target = { type: "RECEIVING", targetId: line.id, warehouseId: materialWarehouse.id } as const;
    await expect(createInspection({ ...target, quantity: "21" })).rejects.toThrow("超えています");

    await expect(createInspection({ ...target, quantity: "20", defect: "4" })).rejects.toThrow("不合格品の扱い");
    const inspection = await createInspection({ ...target, quantity: "20", defect: "4", disposition: "SCRAP" });
    // 入荷の 1 明細に、受入検査は 1 つまで
    await expect(createInspection({ ...target, quantity: "5" })).rejects.toThrow(inspection.number);
    await approveInspection(inspection.id);
    expect((await positionOf(material.id)).onHand.sub(before.onHand).toString()).toBe("-4");
    await expect(cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "誤り")).rejects.toThrow(
      inspection.number,
    );
    await inspections.cancelInspection(management, await inspectionTarget(inspection.id), "再検査で合格");
    expect((await positionOf(material.id)).onHand.toString()).toBe(before.onHand.toString());
    await cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "試験の終了");
  });

  it("受入検査の不合格品を返品すると、返品と発注残に反映し、検査の取消で元に戻す", async () => {
    const material = await itemByCode("M00015");
    const created = await orderMaterial(material.id, "20");
    await approve(created.id);
    const receipt = await receive(created.id, "20");
    const line = await db.goodsReceiptLine.findFirstOrThrow({ where: { goodsReceiptId: receipt.id } });
    const before = await positionOf(material.id);
    const target = { type: "RECEIVING", targetId: line.id, warehouseId: materialWarehouse.id } as const;

    const inspection = await createInspection({ ...target, quantity: "20", defect: "3", disposition: "RETURN_REPLACE" });
    await approveInspection(inspection.id);
    const returned = await db.purchaseReturn.findUniqueOrThrow({
      where: { inspectionId: inspection.id },
      include: { lines: true },
    });
    expect(returned.isReplacement).toBe(true);
    expect(returned.lines[0]!.quantity.toString()).toBe("3");
    expect(returned.amount.toString()).toBe(line.unitPrice.mul(3).floor().toString());
    expect((await positionOf(material.id)).onHand.sub(before.onHand).toString()).toBe("-3");
    const movement = await db.stockMovement.findFirstOrThrow({
      where: { purchaseReturnLine: { purchaseReturnId: returned.id } },
    });
    expect(movement.type).toBe("PURCHASE_RETURN");
    // 代替品を待つため、発注残に戻る
    const reopened = await db.purchaseOrder.findUniqueOrThrow({ where: { id: created.id }, include: { lines: true } });
    expect(reopened.status).toBe("ORDERED");
    expect(reopened.lines[0]!.receivedQuantity.toString()).toBe("17");
    // 検査から作った返品は、返品の画面からは取り消せない
    await expect(
      purchaseReturns.cancelPurchaseReturn(warehouse, { id: returned.id, version: returned.version }, "誤り"),
    ).rejects.toThrow(inspection.number);
    // 返品した分は、もう一度返品できない
    const receiptLine = await db.goodsReceiptLine.findUniqueOrThrow({ where: { id: line.id }, include: returnableInclude });
    expect(returnableQuantityOf(receiptLine).toString()).toBe("17");

    await inspections.cancelInspection(management, await inspectionTarget(inspection.id), "再検査で合格");
    expect((await positionOf(material.id)).onHand.toString()).toBe(before.onHand.toString());
    expect((await db.purchaseReturn.findUniqueOrThrow({ where: { id: returned.id } })).cancelledAt).not.toBeNull();
    const restored = await db.purchaseOrder.findUniqueOrThrow({ where: { id: created.id }, include: { lines: true } });
    expect(restored.status).toBe("COMPLETED");
    expect(restored.lines[0]!.receivedQuantity.toString()).toBe("20");
    await cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "試験の終了");
  });

  it("抜き取りで不合格のロットは全数を除き、合格した検査ではロットを不合格にできない", async () => {
    const material = await itemByCode("M00015");
    const created = await orderMaterial(material.id, "20");
    await approve(created.id);
    const receipt = await receive(created.id, "20");
    const line = await db.goodsReceiptLine.findFirstOrThrow({ where: { goodsReceiptId: receipt.id } });
    const before = await positionOf(material.id);
    const target = { type: "RECEIVING", targetId: line.id, warehouseId: materialWarehouse.id } as const;
    await expect(createInspection({ ...target, quantity: "5", rejectScope: "LOT", disposition: "SCRAP" })).rejects.toThrow(
      "検査が不合格のとき",
    );
    const inspection = await createInspection({
      ...target,
      quantity: "5",
      defect: "2",
      rejectScope: "LOT",
      disposition: "RETURN_REFUND",
    });
    expect((await db.inspection.findUniqueOrThrow({ where: { id: inspection.id } })).rejectedQuantity.toString()).toBe(
      "20",
    );
    await approveInspection(inspection.id);
    expect((await positionOf(material.id)).onHand.sub(before.onHand).toString()).toBe("-20");
    const returned = await db.purchaseReturn.findUniqueOrThrow({ where: { inspectionId: inspection.id } });
    expect(returned.isReplacement).toBe(false);
    // 代金を引いてもらう返品では、発注は完了のまま
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("COMPLETED");
    await inspections.cancelInspection(management, await inspectionTarget(inspection.id), "試験の終了");
    expect((await positionOf(material.id)).onHand.toString()).toBe(before.onHand.toString());
    await cancelGoodsReceipt(warehouse, await receiptTarget(receipt.id), "試験の終了");
  });

  it("規格と測定値があれば数値で、なければ入力した判定で決める", () => {
    const line = { lowerLimit: "9.98", upperLimit: "10.02", measuredValue: "10.02", judgement: "FAIL" } as const;
    expect(judgeMeasurement(line)).toBe(true);
    expect(judgeMeasurement({ ...line, measuredValue: "10.0201" })).toBe(false);
    expect(judgeMeasurement({ ...line, upperLimit: null, measuredValue: "99" })).toBe(true);
    expect(judgeMeasurement({ lowerLimit: null, upperLimit: null, measuredValue: null, judgement: "FAIL" })).toBe(false);
  });

  it("不合格の項目を合格とするときは、理由が必要", () => {
    const values = {
      type: "IN_PROCESS",
      targetId: "01900000-0000-7000-8000-000000000000",
      warehouseId: "",
      inspectionDate: today,
      inspectorId: "01900000-0000-7000-8000-000000000000",
      standardId: "",
      quantity: "1",
      notes: "",
      measurements: [
        { standardItemId: "", name: "外径", lowerLimit: "1", upperLimit: "2", unit: "mm", measuredValue: "3", judgement: "PASS", notes: "" },
      ],
      defects: [],
    };
    expect(inspectionSchema.safeParse(values).error?.issues[0]?.path).toEqual(["notes"]);
    expect(inspectionSchema.safeParse({ ...values, notes: "得意先の承認済み" }).success).toBe(true);
  });
});
