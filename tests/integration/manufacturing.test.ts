import { afterAll, describe, expect, it } from "vitest";
import { calculateRequirements, listBomVersions } from "@/features/boms/queries";
import { bomCalculationSchema } from "@/features/boms/schema";
import { loadCalendar } from "@/features/calendar/service";
import { listCompletions } from "@/features/completions/queries";
import { completionListSchema } from "@/features/completions/schema";
import * as inspections from "@/features/inspections/service";
import { getCapacityOutlook } from "@/features/production/capacity";
import { listDelays } from "@/features/production/delay-queries";
import { listProductionOrders } from "@/features/production/queries";
import { assignmentSchema, productionListSchema } from "@/features/production/schema";
import * as production from "@/features/production/service";
import { dailyOutput, getKanban, listGantt, listProgress, processResults } from "@/features/production-progress/queries";
import { progressListSchema } from "@/features/production-progress/schema";
import { removeBomVersion, updateBom } from "@/features/products/bom-service";
import { getBomOn } from "@/features/products/queries";
import { bomSchema } from "@/features/products/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { type CorrectWorkFormValues, correctWorkSchema, workLogSchema } from "@/features/work-logs/schema";
import * as work from "@/features/work-logs/service";
import { formatTime, fromIsoDate, toIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  buyer,
  confirmedOrder,
  employeeIdOf,
  materialWarehouse,
  orderMaterial,
  planInput,
  planner,
  planTarget,
  positionOf,
  productWarehouse,
  purchaseTarget,
  releasedPlan,
  today,
  workSlot,
} from "../support/flows";
import {
  createInspection,
  defectId,
  inspectionTarget,
  moveAll,
  orderOf,
  record,
  worker,
} from "../support/shopfloor";

afterAll(() => db.$disconnect());

const calendar = await loadCalendar(db);
const auditsOf = (entityType: string, entityId: string) =>
  db.auditLog.findMany({ where: { entityType, entityId }, orderBy: { id: "asc" } });

/** 開始日を決めた計画 */
const planFrom = (itemId: string, quantity: string, baseDate: string) => ({
  ...planInput(itemId, quantity),
  schedule: "FORWARD" as const,
  baseDate,
});

describe("部品構成の版と適用開始日", () => {
  const revise = async (code: string, quantity: string, effectiveFrom: string) => {
    const item = await itemByCode(code);
    const bom = (await getBomOn(db, item.id, effectiveFrom))!;
    return updateBom(
      planner,
      item.id,
      item.version,
      bomSchema.parse({
        effectiveFrom,
        notes: "設計変更",
        lines: bom.lines.map((line, index) => ({
          componentItemId: line.componentItemId,
          quantity: index === 0 ? quantity : line.quantity.toString(),
          lossRate: line.lossRate.toString(),
          notes: line.notes,
        })),
      }),
    );
  };

  it("製造を始める日に適用している版で計画し、使っている版は取り消せない", async () => {
    const product = await itemByCode("P00015");
    const change = calendar.shift(today, 30);
    await expect(revise("P00015", "0.05", addCalendarDays(today, -1))).rejects.toThrow("今日以降の日付");
    const { revision } = await revise("P00015", "0.05", change);
    expect(revision).toBe(2);
    const statuses = async () => (await listBomVersions(product.id)).map((row) => [row.revision, row.status]);
    expect(await statuses()).toEqual([[2, "FUTURE"], [1, "CURRENT"]]);

    // 1 個あたり 0.025m から 0.05m に変わる(ロス率 5%)
    const before = await production.createProductionOrder(planner, planFrom(product.id, "100", calendar.shift(change, -1)));
    const after = await production.createProductionOrder(planner, planFrom(product.id, "100", change));
    const required = async (id: string) => String((await orderOf(id)).materials[0]!.requiredQuantity);
    expect(await required(before.id)).toBe("2.625");
    expect(await required(after.id)).toBe("5.25");

    const calculate = (values: object) => calculateRequirements(product.id, bomCalculationSchema.parse({ quantity: "100", ...values }));
    expect(String((await calculate({})).totals[0]!.required)).toBe("2.625");
    expect(String((await calculate({ date: change })).totals[0]!.required)).toBe("5.25");
    expect(await calculate({ version: "2" })).toMatchObject({ baseDate: change, root: { revision: 2 } });

    const versions = await listBomVersions(product.id);
    await expect(removeBomVersion(planner, { id: versions[0]!.id })).rejects.toThrow(after.number);
    await expect(removeBomVersion(planner, { id: versions[1]!.id })).rejects.toThrow("適用が始まった版");
    await production.cancelProductionOrder(planner, await planTarget(after.id), "試験の終了");
    // 取り消した計画も、どの版で立てたかを残す
    await expect(removeBomVersion(planner, { id: versions[0]!.id })).rejects.toThrow(after.number);
    await production.cancelProductionOrder(planner, await planTarget(before.id), "試験の終了");
  });

  it("計画で使っていない、適用前の版は取り消せる", async () => {
    const product = await itemByCode("P00009");
    await revise("P00009", "0.07", calendar.shift(today, 10));
    const [future] = await listBomVersions(product.id);
    await removeBomVersion(planner, { id: future!.id });
    expect((await listBomVersions(product.id)).map((row) => row.revision)).toEqual([1]);
    expect((await auditsOf("product", product.id)).at(-1)!.summary).toContain("第2版");
  });
});

describe("担当者の割り当て", () => {
  const assign = async (id: string, assignees: string[], values: object = {}) => {
    const order = await orderOf(id);
    await production.assignProductionOrder(
      planner,
      await planTarget(id),
      assignmentSchema.parse({
        departmentId: "NONE",
        managerId: "",
        priority: "NORMAL",
        notes: "",
        operations: order.operations.map((row, index) => ({
          operationId: row.id,
          assigneeId: assignees[index] ?? "",
          notes: "",
        })),
        ...values,
      }),
    );
  };

  it("担当になった人に知らせ、次の計画に引き継ぐ", async () => {
    const product = await itemByCode("P00005");
    const workerId = await employeeIdOf(worker);
    const manager = await db.employee.findUniqueOrThrow({ where: { code: "E0013" } });
    const id = await releasedPlan(product.id, "5");
    const sent = () => db.notification.count({ where: { userId: worker.actor.id, href: `/production-orders/${id}` } });
    const before = await sent();
    await assign(id, ["", workerId], { departmentId: manager.departmentId, managerId: manager.id, priority: "URGENT" });
    expect((await sent()) - before).toBe(1);
    expect(await orderOf(id)).toMatchObject({ departmentId: manager.departmentId, managerId: manager.id, priority: "URGENT" });
    expect(Object.keys((await auditsOf("productionOrder", id)).at(-1)!.changes as object)).toContain("優先度");

    // 部署と優先度で絞り込める
    const list = (values: object) =>
      listProductionOrders(productionListSchema.parse({ q: product.code, size: "100", ...values }));
    const found = async (values: object) => (await list(values)).rows.some((row) => row.id === id);
    expect(await found({ department: manager.departmentId, priority: "URGENT" })).toBe(true);
    expect(await found({ priority: "HIGH" })).toBe(false);

    const next = await production.createProductionOrder(planner, planInput(product.id, "5"));
    expect((await orderOf(next.id)).operations.map((row) => row.assigneeId)).toEqual([null, workerId, null, null]);
    // 計画を作り直しても、担当者は残る
    await production.updateProductionOrder(planner, await planTarget(next.id), planInput(product.id, "8"));
    expect((await orderOf(next.id)).operations[1]!.assigneeId).toBe(workerId);
    for (const target of [next.id, id]) {
      await production.cancelProductionOrder(planner, await planTarget(target), "試験の終了");
    }
    await expect(assign(id, [])).rejects.toThrow("完成か取消のあと");
  });

  it("退職した社員と、外注する工程の担当者は受け付けない", async () => {
    const { id } = await production.createProductionOrder(planner, planInput((await itemByCode("P00008")).id, "5"));
    const retired = await db.employee.findUniqueOrThrow({ where: { code: "E0021" } });
    await expect(assign(id, [retired.id])).rejects.toMatchObject({
      fieldErrors: { "operations.0.assigneeId": "在籍中の社員を選択してください。" },
    });
    await expect(assign(id, ["", await employeeIdOf(worker)])).rejects.toThrow("外注する工程");
    expect((await orderOf(id)).operations.every((row) => row.assigneeId === null)).toBe(true);
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
  });
});

describe("計画の確認", () => {
  it("在庫、入荷予定、不足を区別して、材料がそろうかを示す", async () => {
    const product = await itemByCode("P00013");
    const check = async (quantity: string, baseDate: string) =>
      (await production.previewProductionPlan(planner, planFrom(product.id, quantity, baseDate))).materials[0]!;
    const soon = calendar.shift(today, 1);
    const later = calendar.shift(today, 60);
    expect(await check("1", soon)).toMatchObject({ code: "M00015", status: "STOCK", shortage: "0" });

    const short = await check("2000", later);
    expect(short.status).toBe("SHORT");
    expect(Number(short.shortage)).toBeGreaterThan(0);
    const order = await orderMaterial(short.itemId, String(Math.ceil(Number(short.shortage))));
    const line = await db.purchaseOrderLine.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    // 同じ入荷でも、製造を始める日によって、間に合うかどうかが変わる
    expect(await check("2000", later)).toMatchObject({ status: "INCOMING", arrival: toIsoDate(line.dueDate), shortage: "0" });
    expect(await check("2000", soon)).toMatchObject({ status: "LATE", arrival: toIsoDate(line.dueDate) });
    await purchasing.removePurchaseOrder(buyer, await purchaseTarget(order.id));
  });

  it("登録済みの計画を編集するときは、自分の分を二重に数えない", async () => {
    const product = await itemByCode("P00013");
    const input = planFrom(product.id, "100", calendar.shift(today, 60));
    const before = (await production.previewProductionPlan(planner, input)).materials[0]!;
    const { id } = await production.createProductionOrder(planner, input);
    const reserved = async (editingId?: string) =>
      Number((await production.previewProductionPlan(planner, input, editingId)).materials[0]!.reserved);
    expect(await reserved(id)).toBeCloseTo(Number(before.reserved));
    expect(await reserved()).toBeCloseTo(Number(before.reserved) + Number(before.required));
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
  });

  it("同じ日に重なる計画で、工程の能力を超えることを示す", async () => {
    const product = await itemByCode("P00006");
    // 旋盤加工は、45 分 + 340 個 × 4 分 = 1405 分。1 日の能力は 1440 分
    const input = planFrom(product.id, "340", calendar.shift(today, 120));
    const turning = async () => (await production.previewProductionPlan(planner, input)).operations[0]!;
    expect(await turning()).toMatchObject({ peakPercent: 98, overDates: [] });
    const { id } = await production.createProductionOrder(planner, input);
    expect(await turning()).toMatchObject({ peakPercent: 195, overDates: [input.baseDate] });
    const editing = await production.previewProductionPlan(planner, input, id);
    expect(editing.operations[0]!.peakPercent).toBe(98);
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
  });

  it("これから 10 稼働日の負荷から、ボトルネックの工程を見つける", async () => {
    const product = await itemByCode("P00006");
    const process = await db.process.findUniqueOrThrow({ where: { code: "OP020" } });
    const load = async () => (await getCapacityOutlook(today, calendar)).rows.find((row) => row.id === process.id)!;
    const before = await load();
    const start = calendar.align(today, 1);
    const { id } = await production.createProductionOrder(planner, planFrom(product.id, "3500", start));
    const planned = await load();
    // 45 分 + 3500 個 × 4 分
    expect(planned.plannedMinutes - before.plannedMinutes).toBe(14045);
    expect(planned.isBottleneck).toBe(true);
    expect((await getCapacityOutlook(today, calendar)).rows.filter((row) => row.isBottleneck)).toHaveLength(1);
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
    expect(await load()).toEqual(before);
  });

  it("必要日に間に合わない計画を、遅れの一覧に載せる", async () => {
    const product = await itemByCode("P00006");
    const { id } = await production.createProductionOrder(planner, {
      ...planFrom(product.id, "10", calendar.shift(today, 5)),
      dueDate: calendar.shift(today, 3),
    });
    const found = async () => (await listDelays(today, calendar)).find((row) => row.id === id);
    expect((await found())?.delay).toMatchObject({ level: "EXPECTED", cause: "計画した日程が、必要日に間に合いません" });
    await db.productionOrder.update({ where: { id }, data: { dueDate: fromIsoDate(addCalendarDays(today, -1)) } });
    expect((await found())?.delay.level).toBe("LATE");
    await production.cancelProductionOrder(planner, await planTarget(id), "試験の終了");
    expect(await found()).toBeUndefined();
  });
});

/** 登録した内容のうち、values だけを変える */
const correct = async (id: string, values: Partial<CorrectWorkFormValues>, version?: number) => {
  const log = await db.workLog.findUniqueOrThrow({ where: { id } });
  await work.updateWork(
    worker,
    { id, version: version ?? log.version },
    correctWorkSchema.parse({
      employeeId: log.employeeId,
      workType: log.workType,
      workDate: toIsoDate(log.workDate),
      startTime: formatTime(log.startedAt!),
      endTime: formatTime(log.endedAt!),
      breakMinutes: String(log.breakMinutes),
      goodQuantity: log.goodQuantity.toString(),
      defectQuantity: log.defectQuantity.toString(),
      defectCategoryId: log.defectCategoryId ?? "",
      notes: log.notes,
      reason: "入力の誤り",
      ...values,
    }),
  );
};

describe("作業の時間の重なり", () => {
  it("同じ人の時間は重ならず、別の人なら同じ時間に登録できる", async () => {
    const id = await releasedPlan((await itemByCode("P00006")).id, "100");
    const [turning] = (await orderOf(id)).operations;
    const [ownId, otherId] = [await employeeIdOf(worker), await employeeIdOf(planner)];
    const slot = await workSlot(ownId, 120);
    const input = (values: object) =>
      workLogSchema.parse({
        operationId: turning!.id,
        employeeId: ownId,
        workType: "RUN",
        ...slot,
        goodQuantity: "1",
        defectQuantity: "",
        defectCategoryId: "",
        notes: "",
        complete: "NO",
        ...values,
      });
    // 同じ時間を 2 つの画面から同時に登録しても、片方だけになる
    const results = await Promise.allSettled([work.recordWork(planner, input({})), work.recordWork(planner, input({}))]);
    expect(results.map((row) => row.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    await expect(work.recordWork(worker, input({}))).rejects.toThrow("時間が重なっています");
    await work.recordWork(planner, input({ employeeId: otherId }));

    const next = await workSlot(ownId, 30);
    expect(next.startTime).toBe(slot.endTime);
    const { id: logId } = await work.recordWork(worker, input(next));
    await expect(correct(logId, { startTime: slot.startTime, workDate: slot.workDate })).rejects.toThrow("時間が重なっています");
    await expect(
      work.recordWork({ ...planner, now: new Date(Date.now() - 24 * 60 * 60 * 1000) }, input({ workDate: today })),
    ).rejects.toThrow("今日までの日付");
    await expect(
      work.recordWork(worker, input({ workDate: addCalendarDays(today, -45) })),
    ).rejects.toThrow("発行した日以降");
  });
});

describe("作業実績の訂正", () => {
  it("数量・時間・原価と工程の時刻を計算し直し、理由を監査ログに残す", async () => {
    const id = await releasedPlan((await itemByCode("P00006")).id, "100");
    const [turning, finishing] = (await orderOf(id)).operations;
    const log = await record(turning!.id, { good: "60", minutes: 120 });
    const before = await db.workLog.findUniqueOrThrow({ where: { id: log.id } });
    expect((await orderOf(id)).startedAt).toEqual(before.startedAt);

    await expect(correct(log.id, {})).rejects.toThrow("変更した項目がありません");
    await correct(log.id, { goodQuantity: "58", defectQuantity: "2", defectCategoryId: await defectId("DIMENSION"), breakMinutes: "30" });
    const after = await db.workLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(after.minutes).toBe(90);
    expect(String(after.laborCost)).toBe(String(turning!.laborRate.mul(90).div(60)));
    const [operation] = (await orderOf(id)).operations;
    expect([operation!.goodQuantity, operation!.defectQuantity].map(String)).toEqual(["58", "2"]);
    const audit = (await auditsOf("workLog", log.id)).at(-1)!;
    expect(audit).toMatchObject({ action: "UPDATE", actorId: worker.actor.id });
    expect(audit.changes).toMatchObject({ 良品数: { before: "60", after: "58" }, 訂正の理由: { before: "", after: "入力の誤り" } });

    // 古い画面からの訂正と、ほかの人の記録の訂正は受け付けない
    await expect(correct(log.id, { goodQuantity: "1" }, before.version)).rejects.toThrow("ほかの利用者");
    const other = await record(turning!.id, { good: "5" }, planner);
    await expect(correct(other.id, { goodQuantity: "6" })).rejects.toThrow("ほかの社員");

    // 次の工程に渡した分より、減らすことはできない
    await record(finishing!.id, { good: "63" });
    await expect(correct(log.id, { goodQuantity: "50" })).rejects.toThrow("63個を処理している");
  });

  it("完了した工程では、良品と不良の振り分けだけを変えられる", async () => {
    const id = await releasedPlan((await itemByCode("P00006")).id, "20");
    const [turning, finishing] = (await orderOf(id)).operations;
    await record(turning!.id, { good: "20", complete: true });
    const last = await record(finishing!.id, { good: "20", complete: true });
    await expect(correct(last.id, { goodQuantity: "18" })).rejects.toThrow("合計を変えられません");
    await correct(last.id, { goodQuantity: "19", defectQuantity: "1", defectCategoryId: await defectId("APPEARANCE") });
    const order = await orderOf(id);
    expect([order.status, order.operations[1]!.status, String(order.operations[1]!.goodQuantity)]).toEqual([
      "INSPECTION",
      "COMPLETED",
      "19",
    ]);

    // 検査を登録したら、検査数の元になる数量は変えられないが、時間は直せる
    const inspection = await createInspection({ type: "FINAL", targetId: id, warehouseId: productWarehouse.id, quantity: "19" });
    await expect(
      correct(last.id, { goodQuantity: "20", defectQuantity: "", defectCategoryId: "" }),
    ).rejects.toThrow(inspection.number);
    await correct(last.id, { breakMinutes: "10" });
  });
});

describe("完成の登録", () => {
  /** 全工程と検査が終わり、部材だけを出庫していない製造指示 */
  async function inspected(code: string, customer: string, quantity: string) {
    const { orderId: salesOrderId, lineId, itemId } = await confirmedOrder(code, customer, quantity);
    const id = await releasedPlan(itemId, quantity, lineId);
    for (const operation of (await orderOf(id)).operations) {
      await record(operation.id, { good: quantity, minutes: 30, complete: true });
    }
    const inspection = await createInspection({ type: "FINAL", targetId: id, warehouseId: productWarehouse.id, quantity });
    await inspections.requestInspectionApproval(worker, await inspectionTarget(inspection.id));
    const order = await orderOf(id);
    return { id, itemId, salesOrderId, inspectionId: inspection.id, number: order.number, material: order.materials[0]! };
  }

  it("部材の消費、完成品の入庫、原価、受注の進み具合を、まとめて反映する", async () => {
    const { id, itemId, salesOrderId, inspectionId, number, material } = await inspected("P00006", "C0013", "40");
    const [productBefore, materialBefore] = [await positionOf(itemId), await positionOf(material.itemId)];
    // 検査待ちの間も、まだ出庫していない部材は引き当てている
    expect(materialBefore.allocated.gte(material.requiredQuantity.toString())).toBe(true);
    const complete = async (quantity: string) =>
      inspections.approveInspection(planner, await inspectionTarget(inspectionId), [
        { materialId: material.id, warehouseId: materialWarehouse.id, issued: "0", quantity },
      ]);
    const waiting = async () =>
      (await listCompletions(completionListSchema.parse({ q: number }))).rows.map((row) => String(row.producedQuantity));
    expect(await waiting()).toEqual(["40"]);

    // 在庫が足りなければ、承認も入庫も、どれも反映しない
    await expect(complete("0")).rejects.toThrow("使った数を入力してください");
    await expect(complete("99999")).rejects.toThrow("在庫が不足しています");
    expect(await orderOf(id)).toMatchObject({ status: "INSPECTION", completedAt: null });
    expect((await db.inspection.findUniqueOrThrow({ where: { id: inspectionId } })).status).toBe("PENDING");
    expect(String((await positionOf(itemId)).onHand)).toBe(String(productBefore.onHand));
    expect(await db.stockMovement.count({ where: { productionOrderId: id } })).toBe(0);
    expect(await db.productionCost.count({ where: { productionOrderId: id } })).toBe(0);

    // 2 人が同時に登録しても、1 回だけ反映する
    const results = await Promise.allSettled([complete("1.8"), complete("1.8")]);
    expect(results.map((row) => row.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    const order = await orderOf(id);
    expect([order.status, String(order.completedQuantity), String(order.materials[0]!.issuedQuantity)]).toEqual([
      "COMPLETED",
      "40",
      "1.8",
    ]);
    expect(String((await positionOf(itemId)).onHand.sub(productBefore.onHand))).toBe("40");
    expect(String((await positionOf(material.itemId)).onHand.sub(materialBefore.onHand))).toBe("-1.8");
    const movements = await db.stockMovement.findMany({ where: { productionOrderId: id }, orderBy: { type: "asc" } });
    expect(movements.map((row) => [row.type, String(row.quantity), row.inspectionId]).toSorted()).toEqual([
      ["ISSUE", "-1.8", inspectionId],
      ["PRODUCTION", "40", inspectionId],
    ]);
    const cost = await db.productionCost.findFirstOrThrow({ where: { productionOrderId: id, cancelledAt: null } });
    const issue = movements.find((row) => row.type === "ISSUE")!;
    expect(String(cost.materialCost)).toBe(String(issue.amount.neg().toDecimalPlaces(0)));
    expect((await auditsOf("salesOrder", salesOrderId)).at(-1)!.changes).toEqual({
      明細1の完成数: { before: "0 / 40個", after: "40 / 40個" },
    });
    expect(await waiting()).toEqual([]);

    // 取り消すと、在庫、出庫済の数、原価、受注の進み具合が、登録する前に戻る
    await inspections.cancelInspection(planner, await inspectionTarget(inspectionId), "数え間違い");
    const restored = await orderOf(id);
    expect([restored.status, String(restored.completedQuantity), String(restored.materials[0]!.issuedQuantity)]).toEqual([
      "INSPECTION",
      "0",
      "0",
    ]);
    expect(String((await positionOf(itemId)).onHand)).toBe(String(productBefore.onHand));
    expect(String((await positionOf(material.itemId)).onHand)).toBe(String(materialBefore.onHand));
    expect(await db.productionCost.count({ where: { productionOrderId: id, cancelledAt: null } })).toBe(0);
    expect((await auditsOf("salesOrder", salesOrderId)).at(-1)!.changes).toEqual({
      明細1の完成数: { before: "40 / 40個", after: "0 / 40個" },
    });
  });

  it("先に出庫した部材は、追加で使った分だけを消費する", async () => {
    const { id, inspectionId, material } = await inspected("P00006", "C0013", "20");
    await moveAll(id, "ISSUE");
    const complete = async (shown: string) =>
      inspections.approveInspection(planner, await inspectionTarget(inspectionId), [
        { materialId: material.id, warehouseId: materialWarehouse.id, issued: shown, quantity: "0.5" },
      ]);
    // 完成の画面を開いたあとに出庫された部材を、もう一度消費しない
    await expect(complete("0")).rejects.toThrow("画面を開いたあとに、");
    await complete(String(material.requiredQuantity));
    const issued = material.requiredQuantity.add("0.5");
    expect(String((await orderOf(id)).materials[0]!.issuedQuantity)).toBe(String(issued));
    await inspections.cancelInspection(planner, await inspectionTarget(inspectionId), "再検査");
    expect(String((await orderOf(id)).materials[0]!.issuedQuantity)).toBe(String(material.requiredQuantity));
  });

  it("ほかの製造指示の部材は消費できない", async () => {
    const [first, second] = [await inspected("P00006", "C0013", "5"), await inspected("P00006", "C0013", "5")];
    await expect(
      inspections.approveInspection(planner, await inspectionTarget(first.inspectionId), [
        { materialId: second.material.id, warehouseId: materialWarehouse.id, issued: "0", quantity: "0.1" },
      ]),
    ).rejects.toThrow("部材が変更されています");
  });
});

describe("生産の進捗", () => {
  it("日ごとの出来高は、最後の工程の良品数で数える", async () => {
    const id = await releasedPlan((await itemByCode("P00006")).id, "50");
    const [turning, finishing] = (await orderOf(id)).operations;
    const range = [addCalendarDays(today, -39), today] as const;
    const output = async () => (await dailyOutput(...range)).reduce((total, row) => total + row.actual, 0);
    const processed = async () =>
      (await processResults(...range)).find((row) => row.id === finishing!.processId)?.good ?? 0;
    const [before, finished] = [await output(), await processed()];
    await record(turning!.id, { good: "50", complete: true });
    expect(await output()).toBe(before);
    const log = await record(finishing!.id, { good: "30" });
    expect(await output()).toBe(before + 30);
    await correct(log.id, { goodQuantity: "28" });
    expect(await output()).toBe(before + 28);
    await record(finishing!.id, { good: "21", defect: "1", complete: true });
    expect(await output()).toBe(before + 49);
    expect(await processed()).toBe(finished + 49);

    // 一覧、カンバン、日程表に同じ製造指示が載る
    const { number } = await orderOf(id);
    const { rows } = await listProgress(progressListSchema.parse({ q: number }), today, calendar);
    expect(rows.map((row) => [row.id, row.actual, row.delay.level])).toEqual([[id, 100, null]]);
    const board = await getKanban(today, calendar, "ALL");
    expect(board.open.find((row) => row.id === id)).toMatchObject({ status: "INSPECTION", inspection: null });
    const gantt = (await listGantt(...range, "ALL")).find((row) => row.id === id)!;
    expect(gantt.operations.every((row) => row.actualStart && row.actualEnd)).toBe(true);
  });
});
