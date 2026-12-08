import { afterAll, describe, expect, it } from "vitest";
import { defectCategories } from "@/features/categories/service";
import { countOpenDefects, listActions, listDefectReports } from "@/features/defect-reports/queries";
import { actionListSchema, defectReportListSchema, defectReportSchema, investigationSchema } from "@/features/defect-reports/schema";
import * as defects from "@/features/defect-reports/service";
import { findCurrentStandard, getStandard } from "@/features/inspection-standards/queries";
import { type StandardFormValues, standardSchema } from "@/features/inspection-standards/schema";
import * as standards from "@/features/inspection-standards/service";
import { standardMeasurements } from "@/features/inspections/form-values";
import { listInspections, listMeasurements } from "@/features/inspections/queries";
import {
  type InspectionFormValues,
  inspectionListSchema,
  inspectionSchema,
  measurementListSchema,
} from "@/features/inspections/schema";
import * as inspections from "@/features/inspections/service";
import * as purchasing from "@/features/purchase-orders/service";
import { fromIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { customerByCode, itemByCode } from "../support/actors";
import {
  approve,
  buyer,
  employeeIdOf,
  materialWarehouse,
  planner,
  receive,
  releasedPlan,
  today,
} from "../support/flows";
import { approveInspection, createInspection, defectId, inspectionTarget, orderOf, record, worker } from "../support/shopfloor";

afterAll(() => db.$disconnect());

// ほかのテストで検査しない製品を使い、最後に基準の使用をやめる
const product = await itemByCode("P00015");
const inspectorId = await employeeIdOf(worker);

const standardInput = (values: Partial<StandardFormValues> = {}) =>
  standardSchema.parse({
    itemId: product.id,
    type: "IN_PROCESS",
    processId: "",
    sampling: "SAMPLE",
    sampleSize: "5",
    allowedDefectRate: "0",
    notes: "",
    items: [
      { name: "外径 φ18", method: "マイクロメーター", lowerLimit: "17.95", upperLimit: "18", unit: "mm", criteria: "" },
      { name: "外観", method: "目視", lowerLimit: "", upperLimit: "", unit: "", criteria: "きずがない" },
    ],
    ...values,
  });
const standardTarget = async (id: string) => {
  const { version } = await db.inspectionStandard.findUniqueOrThrow({ where: { id } });
  return { id, version };
};

/** 最初の工程が終わった製造指示 */
async function startedOrder(quantity: string) {
  const id = await releasedPlan(product.id, quantity);
  const operations = (await orderOf(id)).operations;
  await record(operations[0]!.id, { good: quantity, minutes: 60, complete: true });
  return { id, operation: operations[0]! };
}

describe("検査基準", () => {
  it("検査できる組み合わせだけを登録でき、使用中の基準は 1 つだけ", async () => {
    const { operation } = await startedOrder("20");
    const { processId } = operation;
    const create = (values: Partial<StandardFormValues>) => standards.createStandard(planner, standardInput(values));
    await expect(create({ processId, type: "RECEIVING" })).rejects.toThrow("工程内検査か最終検査");
    const material = await itemByCode("M00020");
    await expect(create({ itemId: material.id, processId })).rejects.toThrow("受入検査だけ");
    await expect(create({ processId, sampleSize: "2.5" })).rejects.toThrow("整数");
    const { id } = await create({ processId });
    await expect(create({ processId })).rejects.toThrow("使用中の検査基準があります");
    await standards.retireStandard(planner, await standardTarget(id));
    const { id: again } = await create({ processId });
    expect((await getStandard(again))!.revision, "もう一度決めるときは、版の番号を続ける").toBe(2);
    await standards.retireStandard(planner, await standardTarget(again));
    await expect(standards.retireStandard(planner, await standardTarget(again))).rejects.toThrow("使用をやめた検査基準");
  });

  it("検査では使用中の版の項目と規格を使い、改訂しても登録済みの検査は変わらない", async () => {
    const { operation } = await startedOrder("20");
    const { processId } = operation;
    const { id } = await standards.createStandard(planner, standardInput({ processId }));
    const current = (await findCurrentStandard(db, { itemId: product.id, type: "IN_PROCESS", processId }))!;
    expect(current.id).toBe(id);
    const input = (values: Partial<InspectionFormValues> = {}) =>
      inspectionSchema.parse({
        type: "IN_PROCESS",
        targetId: operation.id,
        warehouseId: "",
        inspectionDate: today,
        inspectorId,
        standardId: current.id,
        quantity: "5",
        notes: "",
        measurements: standardMeasurements(current.items).map((line) => ({ ...line, measuredValue: line.upperLimit ? "17.98" : "" })),
        defects: [],
        ...values,
      });
    const save = (values?: Partial<InspectionFormValues>) => inspections.createInspection(worker, input(values));
    const [diameter, appearance] = input().measurements.map((line) => ({
      ...line,
      lowerLimit: line.lowerLimit ?? "",
      upperLimit: line.upperLimit ?? "",
      measuredValue: line.measuredValue ?? "",
      standardItemId: line.standardItemId ?? "",
    })) as InspectionFormValues["measurements"];

    await expect(save({ standardId: "" })).rejects.toThrow("検査基準が変わりました");
    await expect(save({ quantity: "4" })).rejects.toThrow("5個の検査が必要です");
    await expect(save({ measurements: [diameter!] })).rejects.toThrow("「外観」の結果を入力");

    // 画面から届いた名前や規格は使わない
    const tampered = { ...diameter!, name: "書き換えた名前", lowerLimit: "1", upperLimit: "99", measuredValue: "18.01" };
    await expect(save({ measurements: [tampered, appearance!] })).rejects.toThrow("特別採用とする理由");
    const special = await save({ measurements: [tampered, appearance!], notes: "得意先の承認済み" });
    const stored = await db.inspection.findUniqueOrThrow({
      where: { id: special.id },
      include: { measurements: { orderBy: { lineNumber: "asc" } } },
    });
    expect(stored.result).toBe("SPECIAL");
    expect(stored.measurements[0]).toMatchObject({ name: "外径 φ18", isPassed: false, method: "マイクロメーター" });
    expect(String(stored.measurements[0]!.upperLimit)).toBe("18");

    const passed = await save();
    await approveInspection(passed.id);
    expect((await db.inspection.findUniqueOrThrow({ where: { id: passed.id } })).result).toBe("PASSED");

    const items = [
      { name: "外径 φ18", method: "マイクロメーター", lowerLimit: "17.97", upperLimit: "18", unit: "mm", criteria: "" },
    ];
    await expect(standards.reviseStandard(planner, await standardTarget(id), standardInput({ processId, items }))).rejects.toThrow(
      "改訂の内容を入力",
    );
    const revised = await standards.reviseStandard(
      planner,
      await standardTarget(id),
      standardInput({ processId, items, notes: "公差を狭めた" }),
    );
    expect((await getStandard(revised.id))!.revision).toBe(current.revision + 1);
    await expect(save(), "開いたあとで改訂された画面からは登録できない").rejects.toThrow("検査基準が変わりました");
    // 登録済みの検査は、登録したときの版で直せる
    await inspections.updateInspection(worker, await inspectionTarget(special.id), input({ notes: "測り直した" }));
    expect(await db.inspection.findUniqueOrThrow({ where: { id: special.id } })).toMatchObject({ result: "PASSED", standardId: id });

    const history = await listMeasurements(measurementListSchema.parse({ q: product.code, name: "外径" }));
    expect(history.total).toBe(2);
    expect(history.rows.every((row) => row.isPassed)).toBe(true);
    await standards.retireStandard(planner, await standardTarget(revised.id));
  });

  it("合格とする不良率を超えたら不合格にし、一覧でも絞り込める", async () => {
    const { operation } = await startedOrder("100");
    const { processId } = operation;
    const values = { processId, sampling: "ALL", sampleSize: "", allowedDefectRate: "2" } as const;
    const { id } = await standards.createStandard(planner, standardInput(values));
    const standard = (await getStandard(id))!;
    const inspect = async (defect: string) =>
      inspections.createInspection(
        worker,
        inspectionSchema.parse({
          type: "IN_PROCESS",
          targetId: operation.id,
          warehouseId: "",
          inspectionDate: today,
          inspectorId,
          standardId: id,
          quantity: "100",
          notes: "",
          measurements: standardMeasurements(standard.items).map((line) => ({ ...line, measuredValue: line.upperLimit ? "17.98" : "" })),
          defects: [{ defectCategoryId: await defectId("DIMENSION"), quantity: defect, notes: "" }],
        }),
      );
    const numbers = [await inspect("2"), await inspect("3")].map((row) => row.number);
    const found = async (result: string) =>
      (await listInspections(inspectionListSchema.parse({ q: product.code, result, size: "100" }))).rows.map((row) => row.number);
    expect(await found("PASSED")).toContain(numbers[0]);
    expect(await found("FAILED")).toContain(numbers[1]);
    expect(await found("FAILED")).not.toContain(numbers[0]);
    await standards.retireStandard(planner, await standardTarget(id));
  });
});

describe("不適合と是正処置", () => {
  const reportTarget = async (id: string) => {
    const { version } = await db.defectReport.findUniqueOrThrow({ where: { id } });
    return { id, version };
  };
  const reportInput = async (values: Partial<Record<string, string>> = {}) =>
    defectReportSchema.parse({
      source: "OTHER",
      occurredOn: today,
      inspectionId: "",
      workLogId: "",
      itemId: product.id,
      productionNumber: "",
      customerId: "",
      supplierId: "",
      defectCategoryId: await defectId("DIMENSION"),
      quantity: "3",
      description: "外径が上限を超えていた",
      reporterId: inspectorId,
      ...values,
    });
  const addAction = async (id: string, dueDate = today) => {
    await defects.addCorrectiveAction(planner, {
      ...(await reportTarget(id)),
      type: "CORRECTIVE",
      description: "刃先を交換する個数を決める",
      assigneeId: inspectorId,
      dueDate,
    });
    return (await db.correctiveAction.findFirstOrThrow({ where: { defectReportId: id }, orderBy: { createdAt: "desc" } })).id;
  };
  const investigate = async (id: string, disposition = "REWORK") =>
    defects.investigateDefect(
      planner,
      investigationSchema.parse({ ...(await reportTarget(id)), cause: "刃先の摩耗", disposition, dispositionNotes: "" }),
    );

  it("原因、対策、効果の確認がそろうまで完了にできない", async () => {
    const before = await countOpenDefects();
    const { id, number } = await defects.createDefectReport(worker, await reportInput());
    expect(number).toMatch(/^NC/);
    const close = async () => defects.closeDefectReport(planner, await reportTarget(id), "再発していない");
    await expect(close()).rejects.toThrow("原因と、不適合品の扱い");
    await expect(investigate(id, "RETURN")).rejects.toThrow("仕入先がある不適合だけ");
    await investigate(id);
    await expect(close()).rejects.toThrow("対策を1件以上");

    const actionId = await addAction(id);
    expect((await db.defectReport.findUniqueOrThrow({ where: { id } })).status).toBe("IN_PROGRESS");
    const notices = await db.notification.findMany({ where: { userId: worker.actor.id, href: `/defect-reports/${id}` } });
    expect(notices.map((row) => row.title)).toContain("不適合の対策を担当することになりました");
    await expect(close()).rejects.toThrow("効果を確認していない対策");
    const complete = (by = worker) =>
      defects.completeCorrectiveAction(by, { id: actionId, completedOn: today, result: "100個ごとに交換する" });
    await expect(
      defects.verifyCorrectiveAction(planner, { id: actionId, verification: "確認" }),
      "実施するまでは、効果を確認できない",
    ).rejects.toThrow("実施を記録した対策だけ");

    // 実施を記録した本人は、効果を確認できない
    await complete(planner);
    await expect(defects.verifyCorrectiveAction(planner, { id: actionId, verification: "確認" })).rejects.toThrow("自分が実施を記録した");
    await defects.returnCorrectiveAction(planner, { id: actionId, reason: "手順書が古いまま" });
    await complete();
    expect((await countOpenDefects()).waiting).toBe(before.waiting + 1);
    await defects.verifyCorrectiveAction(planner, { id: actionId, verification: "3ロットで再発なし" });
    await close();
    expect(await countOpenDefects()).toEqual(before);
    await expect(investigate(id)).rejects.toThrow("完了か取り消した不適合");
    await defects.reopenDefectReport(planner, await reportTarget(id), "再発した");
    expect((await countOpenDefects()).reports).toBe(before.reports + 1);
    await defects.cancelDefectReport(planner, await reportTarget(id), "試験の終了");
    const audits = await db.auditLog.count({ where: { entityType: "defectReport", entityId: id } });
    expect(audits, "報告、調査、対策、実施 2 回、やり直し、確認、完了、再開、取消").toBe(10);
  });

  it("検査と作業実績から報告すると、品目と製造番号をその記録に合わせる", async () => {
    const { id: orderId, operation } = await startedOrder("10");
    const inspection = await createInspection({ type: "IN_PROCESS", targetId: operation.id, quantity: "10", defect: "1" });
    const other = await itemByCode("P00001");
    const { id } = await defects.createDefectReport(worker, await reportInput({ inspectionId: inspection.id, itemId: other.id, quantity: "1" }));
    expect(await db.defectReport.findUniqueOrThrow({ where: { id } })).toMatchObject({
      source: "INSPECTION",
      itemId: product.id,
      productionOrderId: orderId,
    });
    const log = await db.workLog.findFirstOrThrow({ where: { operationId: operation.id } });
    const fromWork = await defects.createDefectReport(worker, await reportInput({ workLogId: log.id }));
    expect(await db.defectReport.findUniqueOrThrow({ where: { id: fromWork.id } })).toMatchObject({
      source: "PRODUCTION",
      productionOrderId: orderId,
    });
    const { number } = await orderOf(orderId);
    const listed = await listDefectReports(defectReportListSchema.parse({ q: number, status: "ACTIVE" }));
    expect(listed.total).toBe(2);
    for (const row of listed.rows) await defects.cancelDefectReport(planner, await reportTarget(row.id), "試験の終了");
  });

  it("得意先からの連絡には得意先が必要で、製造番号は品目と一致しなければならない", async () => {
    const values = await reportInput();
    expect(values.customerId).toBeNull();
    expect(
      defectReportSchema.safeParse({ ...values, inspectionId: "", workLogId: "", supplierId: "", customerId: "", source: "CUSTOMER" }).success,
    ).toBe(false);
    const customer = await customerByCode("C0013");
    const { id } = await startedOrder("5");
    const { number } = await orderOf(id);
    const other = await itemByCode("P00001");
    const input = { source: "CUSTOMER", customerId: customer.id, productionNumber: number.toLowerCase() };
    await expect(defects.createDefectReport(worker, await reportInput({ ...input, itemId: other.id }))).rejects.toThrow(
      "選択した品目の製造番号ではありません",
    );
    await expect(defects.createDefectReport(worker, await reportInput({ ...input, productionNumber: "MO-0" }))).rejects.toThrow(
      "製造番号は見つかりません",
    );
    const created = await defects.createDefectReport(worker, await reportInput(input));
    expect(await db.defectReport.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ productionOrderId: id });
    await defects.cancelDefectReport(planner, await reportTarget(created.id), "試験の終了");
  });

  it("期限を過ぎた対策を数え、一覧で絞り込める。最後の対策を削除すると調査中に戻る", async () => {
    const { id, number } = await defects.createDefectReport(worker, await reportInput());
    await expect(addAction(id, addCalendarDays(today, -1))).rejects.toThrow("今日以降の日付");
    const before = (await countOpenDefects()).overdue;
    const actionId = await addAction(id);
    expect((await countOpenDefects()).overdue).toBe(before);
    await db.correctiveAction.update({ where: { id: actionId }, data: { dueDate: fromIsoDate(addCalendarDays(today, -1)) } });
    expect((await countOpenDefects()).overdue).toBe(before + 1);
    const overdue = await listActions(actionListSchema.parse({ q: number, state: "OVERDUE" }));
    expect(overdue.rows.map((row) => row.id)).toEqual([actionId]);
    await defects.removeCorrectiveAction(planner, { id: actionId });
    expect((await db.defectReport.findUniqueOrThrow({ where: { id } })).status).toBe("OPEN");
    await defects.cancelDefectReport(planner, await reportTarget(id), "試験の終了");
  });
});

describe("不良の分類", () => {
  it("使用を停止した分類は新しく選べないが、登録済みの記録には残る", async () => {
    const code = `T${Date.now()}`.slice(0, 20);
    const { id } = await defectCategories.create(planner, { code, name: `試験の分類${code}`, sortOrder: 99 });
    const { operation } = await startedOrder("10");
    const input = async (notes: string) =>
      inspectionSchema.parse({
        type: "IN_PROCESS",
        targetId: operation.id,
        warehouseId: "",
        inspectionDate: today,
        inspectorId,
        standardId: "",
        quantity: "10",
        notes,
        measurements: [
          { standardItemId: "", name: "外観", lowerLimit: "", upperLimit: "", unit: "", measuredValue: "", judgement: "PASS", notes: "" },
        ],
        defects: [{ defectCategoryId: id, quantity: "1", notes: "" }],
      });
    const inspection = await inspections.createInspection(worker, await input(""));
    await defectCategories.setActive(planner, id, false);
    await expect(inspections.createInspection(worker, await input(""))).rejects.toThrow("使用中の不良の分類");
    await inspections.updateInspection(worker, await inspectionTarget(inspection.id), await input("確認済み"));
    await expect(defectCategories.remove(planner, id)).rejects.toThrow();
    await inspections.removeInspection(worker, await inspectionTarget(inspection.id));
    await defectCategories.remove(planner, id);
  });

  it("受入検査の不合格は、材料の仕入先を引き継いで報告できる", async () => {
    const material = await itemByCode("M00020");
    const [order] = await purchasing.orderShortages(buyer, [{ itemId: material.id, quantity: "8" }]);
    await approve(order!.id);
    const receipt = await receive(order!.id, "8");
    const line = await db.goodsReceiptLine.findFirstOrThrow({
      where: { goodsReceiptId: receipt.id },
      include: { goodsReceipt: true },
    });
    const inspection = await createInspection({
      type: "RECEIVING",
      targetId: line.id,
      warehouseId: materialWarehouse.id,
      quantity: "8",
    });
    const values = {
      source: "INSPECTION",
      occurredOn: today,
      inspectionId: inspection.id,
      workLogId: "",
      itemId: material.id,
      productionNumber: "",
      customerId: "",
      supplierId: "",
      defectCategoryId: await defectId("MATERIAL"),
      quantity: "1",
      description: "表面にさびがある",
      reporterId: inspectorId,
    };
    const { id } = await defects.createDefectReport(worker, defectReportSchema.parse(values));
    const row = await db.defectReport.findUniqueOrThrow({ where: { id } });
    expect(row.supplierId).toBe(line.goodsReceipt.supplierId);
    // 報告の元になった検査は、記録として残す
    await expect(inspections.removeInspection(worker, await inspectionTarget(inspection.id))).rejects.toThrow(row.number);
  });
});
