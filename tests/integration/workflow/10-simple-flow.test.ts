import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { listCosts } from "@/features/costs/queries";
import { costListSchema } from "@/features/costs/schema";
import { type FlowStep, loadFlow } from "@/features/dashboard/flow";
import { getUnbilledSales } from "@/features/invoices/queries";
import { listUpcoming } from "@/features/inventory/queries";
import { addWorkTimes, summarizeOrders, workTimesBy } from "@/features/order-summary/queries";
import { listPayables } from "@/features/payables/queries";
import { breakdownOf } from "@/features/process-steps/calculation";
import { EMPTY_STEP } from "@/features/process-steps/schema";
import { getQuotation } from "@/features/quotations/queries";
import { orderFlow } from "@/features/sales-orders/flow";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { processingOf } from "@/features/sales-orders/progress";
import { getSalesOrder, waitingSalesOrders } from "@/features/sales-orders/queries";
import { listSalesOfOrder } from "@/features/sales/queries";
import { getSystemSetting, updateSystemSetting } from "@/features/settings/service";
import { EMPTY_LINE } from "@/lib/document-lines";
import { sum } from "@/lib/money";
import { nextClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import { addCalendarDays, timeOn } from "@/lib/work-calendar";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { accounting, buyer, materialWarehouse, newCustomer, planner, positionOf, sales, warehouse } from "../../support/flows";
import { refused, send } from "../../support/send";
import { orderOf } from "../../support/shopfloor";
import { targetOf } from "../../support/versions";
import { type Workshop, newWorker, newWorkshop, workday } from "../../support/workshop";

/**
 * 承認、生産計画、最終検査、出荷、在庫を省いた進め方で、見積の計算から入金までを通す。
 * 見積の工程が、外注の分も含めて、そのまま指示書になることを確かめる。
 */

const quotations = await import("@/features/quotations/actions");
const orders = await import("@/features/sales-orders/actions");
const production = await import("@/features/production/actions");
const purchasing = await import("@/features/purchase-orders/actions");
const receipts = await import("@/features/goods-receipts/actions");
const work = await import("@/features/work-logs/actions");
const shipments = await import("@/features/shipments/actions");
const invoices = await import("@/features/invoices/actions");
const payments = await import("@/features/payments/actions");

const SIMPLE = {
  requiresQuotationApproval: false,
  requiresPurchaseApproval: false,
  requiresFinalInspection: false,
  linksInventory: false,
  linksAttendance: false,
};

const expectConsistent = await watchConsistency();
const standard = await getSystemSetting();
const at = (time: string) => vi.setSystemTime(timeOn(workday, time));
let shop: Workshop;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("08:00");
  shop = await newWorkshop();
});
afterAll(async () => {
  vi.useRealTimers();
  await updateSystemSetting(SYSTEM_CONTEXT, standard);
  await db.$disconnect();
});

/** 検収した日の締めで、仕入先に支払う金額(税抜)と支払日 */
async function payableTo(supplierId: string) {
  const terms = await db.supplier.findUniqueOrThrow({ where: { id: supplierId } });
  const dueDate = paymentDueDate(nextClosingDate(workday, terms.closingDay), terms);
  const row = (await listPayables(dueDate.slice(0, 7), workday)).find(({ id }) => id === supplierId);
  return { dueDate, received: Number(row?.received ?? 0), shownDate: row?.dueDate };
}

const quotationInput = (customerId: string, subcontractor: string) => ({
  customerId,
  salesRepId: "",
  subject: "搬送装置の駆動軸",
  inquiryDate: "",
  inquiryNotes: "",
  issueDate: workday,
  validUntil: addCalendarDays(workday, 30),
  deliveryTerms: "",
  deliveryPlace: "",
  paymentTerms: "",
  notes: "",
  internalNotes: "",
  lines: [
    {
      ...EMPTY_LINE,
      name: "駆動軸",
      specification: "AX-101",
      quantity: "10",
      unit: "個" as const,
      unitPrice: "3180",
      materialUnitCost: "1200",
      profitRate: "20",
      processes: [
        { ...EMPTY_STEP, processId: shop.lathe, setupMinutes: "30", runMinutes: "6", hourlyRate: "6000" },
        {
          ...EMPTY_STEP,
          processId: shop.finish,
          type: "OUTSOURCED" as const,
          supplierId: subcontractor,
          outsourceUnitPrice: "300",
          outsourceDays: "3",
          notes: "黒染め",
        },
        { ...EMPTY_STEP, processId: shop.finish, setupMinutes: "", runMinutes: "3", hourlyRate: "5000" },
      ],
    },
  ],
});

it("標準の進め方では、見積と発注を、承認なしに確定できない", async () => {
  const customer = await newCustomer();
  const { id } = await send(sales, quotations.createQuotationAction, quotationInput(customer.id, shop.barSupplier.id));
  await refused(sales, quotations.confirmQuotationAction, await targetOf("quotation", id), "承認が必要です");
});

it("見積の計算から、指示書、外注、工数の入力、売上、入金まで、承認と在庫を経ずにつながる", async () => {
  await updateSystemSetting(SYSTEM_CONTEXT, { ...standard, ...SIMPLE });
  const customer = await newCustomer({ taxRounding: "FLOOR" });
  const operator = await newWorker("試験 六郎");
  const owed = await payableTo(shop.barSupplier.id);
  const stockOfBar = await positionOf(shop.bar);

  // ---- 見積: 旋盤 90分 × 6,000円、外注 300円 × 10、仕上 30分 × 5,000円、材料 1,200円 × 10、諸経費 20%
  const created = await send(sales, quotations.createQuotationAction, quotationInput(customer.id, shop.barSupplier.id));
  await send(sales, quotations.confirmQuotationAction, await targetOf("quotation", created.id));
  const quotation = (await getQuotation(created.id))!;
  expect(quotation.status).toBe("APPROVED");
  const breakdown = breakdownOf(quotation.lines[0]!);
  expect(breakdown.map((row) => String(row.amount))).toEqual(["12000", "9000", "3000", "2500", "5300"]);
  expect(String(sum(breakdown.map((row) => row.amount)))).toBe(quotation.subtotal.toString());

  // ---- 受注: 見積の品名から、製品を自動で登録する
  const { defaultValues } = salesOrderFormPropsFromQuotation(quotation);
  const order = await send(sales, orders.createSalesOrderAction, {
    ...defaultValues,
    lines: defaultValues.lines.map((line) => ({ ...line, dueDate: addCalendarDays(workday, 28) })),
  });
  await send(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", order.id));
  const ordered = (await getSalesOrder(order.id))!;
  expect([ordered.linksInventory, ordered.lines[0]!.item.name, processingOf(ordered.lines[0]!)]).toEqual([
    false,
    "駆動軸",
    "社内+外注",
  ]);
  await refused(
    warehouse,
    shipments.recordOrderSaleAction,
    { ...(await targetOf("salesOrder", order.id)), salesDate: workday },
    "売上にできる製品がありません",
  );

  expect((await waitingSalesOrders()).uninstructed).toContain(order.id);

  // ---- 指示書: 見積の工程を、外注の分も写して発行する
  await send(planner, production.createOrderInstructionsAction, { id: order.id, release: true });
  const { id: instructionId } = await db.productionOrder.findFirstOrThrow({
    where: { salesOrderLine: { salesOrderId: order.id } },
  });
  const instruction = await orderOf(instructionId);
  expect([instruction.status, instruction.hasOwnSteps, instruction.linksInventory]).toEqual(["RELEASED", true, false]);
  expect(String(instruction.plannedMaterialCost)).toBe("12000");
  const [lathe, subcontract, finish] = instruction.operations;
  expect(instruction.operations.map((row) => [row.processId, row.isOutsourced, row.supplierId, row.notes])).toEqual([
    [shop.lathe, false, null, ""],
    [shop.finish, true, shop.barSupplier.id, "黒染め"],
    [shop.finish, false, null, ""],
  ]);
  expect(instruction.operations.map((row) => Number(row.plannedMinutes))).toEqual([90, 0, 30]);
  await refused(
    planner,
    production.createOrderInstructionsAction,
    { id: order.id, release: true },
    "指示書を作っていない明細はありません",
  );

  // ---- 発注: 材料の注文書と、協力会社への加工依頼書の 2 種類
  const { id: materialOrder } = await send(buyer, purchasing.createPurchaseOrderAction, {
    type: "MATERIAL",
    supplierId: shop.boltSupplier.id,
    orderDate: workday,
    productionOrderId: instructionId,
    deliveryPlace: "",
    suppliedItems: "",
    workInstructions: "",
    notes: "",
    internalNotes: "",
    lines: [
      { ...EMPTY_LINE, itemId: shop.bar, quantity: "10", unit: "本", unitPrice: "1100", dueDate: addCalendarDays(workday, 2) },
    ],
  });
  await send(buyer, purchasing.orderOperationAction, { operationId: subcontract!.id });
  const { id: subcontractOrder } = await db.purchaseOrder.findFirstOrThrow({
    where: { lines: { some: { operationId: subcontract!.id } } },
  });
  const receive = async (id: string) => {
    const { lines } = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    await send(warehouse, receipts.createGoodsReceiptAction, {
      purchaseOrderId: id,
      orderVersion: (await targetOf("purchaseOrder", id)).version,
      warehouseId: materialWarehouse.id,
      receiptDate: workday,
      deliveryNoteNumber: "",
      notes: "",
      lines: lines.map((line) => ({
        purchaseOrderLineId: line.id,
        deliveredQuantity: line.quantity.toString(),
        rejectedQuantity: "0",
        rejectReason: "",
      })),
    });
  };
  for (const id of [materialOrder, subcontractOrder]) {
    await send(buyer, purchasing.placePurchaseOrderAction, await targetOf("purchaseOrder", id));
  }
  // 受注のために注文した材料は、在庫の入荷の予定に数えない
  expect(String((await positionOf(shop.bar)).onOrder)).toBe(String(stockOfBar.onOrder));
  const numberOf = async (id: string) => (await db.purchaseOrder.findUniqueOrThrow({ where: { id } })).number;
  expect(JSON.stringify(await listUpcoming(shop.bar))).not.toContain(await numberOf(materialOrder));
  await receive(materialOrder);

  // ---- 工数: 段取り、加工、検査の時間を、出勤の打刻がなくても入力できる
  const record = (operationId: string, workType: "SETUP" | "RUN" | "INSPECTION", from: string, to: string, good = "") =>
    send(operator, work.recordWorkAction, {
      operationId,
      employeeId: "",
      workType,
      workDate: workday,
      startTime: from,
      endTime: to,
      breakMinutes: "0",
      goodQuantity: good,
      defectQuantity: "",
      defectCategoryId: "",
      complete: good ? "YES" : "NO",
      notes: "",
    });
  at("17:00");
  await record(lathe!.id, "SETUP", "08:00", "08:30");
  await record(lathe!.id, "RUN", "08:30", "09:30", "10");
  await receive(subcontractOrder);
  await record(finish!.id, "INSPECTION", "10:30", "10:45");
  await record(finish!.id, "RUN", "10:00", "10:30", "10");

  // ---- 完成: 最後の工程の完了と同時に完成になり、在庫は動かない
  const finished = await orderOf(instructionId);
  expect([finished.status, String(finished.completedQuantity)]).toEqual(["COMPLETED", "10"]);
  expect(await db.stockMovement.count({ where: { itemId: { in: [finished.itemId, shop.bar] } } })).toBe(0);
  await send(planner, production.reopenProductionOrderAction, {
    ...(await targetOf("productionOrder", instructionId)),
    reason: "数の確認",
  });
  expect((await orderOf(instructionId)).status).toBe("INSPECTION");
  await send(planner, production.finishProductionOrderAction, await targetOf("productionOrder", instructionId));

  const ready = await waitingSalesOrders();
  expect([ready.uninstructed.includes(order.id), ready.saleable.includes(order.id)]).toEqual([false, true]);

  // ---- 売上 → 請求 → 入金。税込 34,980 円
  await send(warehouse, shipments.recordOrderSaleAction, {
    ...(await targetOf("salesOrder", order.id)),
    salesDate: workday,
  });
  await refused(
    planner,
    production.reopenProductionOrderAction,
    { ...(await targetOf("productionOrder", instructionId)), reason: "数の確認" },
    "売上を計上しているため",
  );
  const { sales: unbilled } = (await getUnbilledSales(customer.id))!;
  const invoice = await send(accounting, invoices.createIndividualInvoiceAction, {
    customerId: customer.id,
    issueDate: workday,
    dueDate: addCalendarDays(workday, 30),
    notes: "",
    saleIds: unbilled.map((row) => row.id),
  });
  await send(accounting, payments.createPaymentAction, {
    customerId: customer.id,
    receivedOn: workday,
    method: "TRANSFER",
    amount: "34980",
    feeAmount: "",
    payerName: "",
    notes: "",
    allocations: [{ invoiceId: invoice.id, amount: "34980" }],
  });
  const steps = orderFlow((await getSalesOrder(order.id))!, await listSalesOfOrder(order.id));
  expect(steps.map((step) => `${step.label}:${step.state}`)).toEqual([
    "見積:done",
    "受注:done",
    "製造:done",
    "売上:done",
    "請求:done",
    "入金:done",
  ]);

  // ---- 原価と利益: 材料は注文書の 1,100 円 × 10、外注は 300 円 × 10、労務費は 90 分 × 3,000 円 + 45 分 × 2,400 円
  const { rows } = await listCosts(costListSchema.parse({ q: finished.number }));
  const { actual, profit } = rows[0]!;
  expect([actual.material, actual.outsourcing, actual.labor, actual.overhead, profit!].map(String)).toEqual([
    "11000",
    "3000",
    "6300",
    "2250",
    "9250",
  ]);

  // ---- 支払予定: 検収した外注費 3,000 円が、外注先の支払日の月に加わる
  const due = await payableTo(shop.barSupplier.id);
  expect([due.received - owed.received, due.shownDate]).toEqual([3000, due.dueDate]);

  // ---- ③ 集計: 段取り、加工、検査の時間を分け、受注ごとの利益を求める
  const filter = { q: ordered.number, from: workday, to: workday };
  const [summary] = await summarizeOrders(filter);
  expect([summary!.amount, summary!.material, summary!.outsourcing, summary!.total, summary!.profit!].map(String)).toEqual([
    "31800",
    "11000",
    "3000",
    "22550",
    "9250",
  ]);
  expect(summary!.minutes).toBe(135);
  const [product] = await workTimesBy("PRODUCT", filter);
  expect([product!.name, product!.setup, product!.run, product!.inspection, product!.rework]).toEqual(["駆動軸", 30, 90, 15, 0]);
  const employees = await workTimesBy("EMPLOYEE", filter);
  expect(employees.map((row) => [row.name, row.total, String(row.labor)])).toEqual([["試験 六郎", 135, "6300"]]);
  expect(addWorkTimes(employees).total).toBe(addWorkTimes([product!]).total);
  expect(await workTimesBy("PRODUCT", { ...filter, q: `${ordered.number}%` })).toEqual([]);
  await expectConsistent();
});

it("ホームの仕事の流れには、権限のある段階だけを示し、在庫と連動しない間は、出荷の代わりに売上待ちを示す", async () => {
  const labelsOf = (steps: FlowStep[]) => steps.map((step) => step.label);
  const all = await loadFlow(new Set(ALL_PERMISSIONS), { linksInventory: false }, workday);
  expect(labelsOf(all.order)).toEqual(["進行中の見積", "指示書待ちの受注"]);
  expect(labelsOf(all.inhouse)).toEqual(["発行前の指示書", "着手前の指示書", "製造中の指示書", "工数を入力する"]);
  expect(labelsOf(all.subcontract)).toEqual(["未依頼の外注工程", "検収待ちの発注", "今月の支払予定"]);
  expect(labelsOf(all.billing)).toEqual(expect.arrayContaining(["売上待ちの受注", "未請求の売上", "入金待ちの請求"]));
  expect(labelsOf(all.summary)).toEqual(["今月の社内工数", "製品別・担当者別の時間", "受注別の原価と利益"]);

  const linked = await loadFlow(new Set(ALL_PERMISSIONS), { linksInventory: true }, workday);
  expect(labelsOf(linked.billing)).toEqual(["出荷待ちの明細", "未請求の売上", "入金待ちの請求"]);

  // 現場の担当者には、金額も、ほかの部門の件数も見せない
  const worker = await loadFlow(new Set<Permission>(["workLogs.view", "workLogs.edit"]), { linksInventory: false }, workday);
  expect([worker.order, worker.subcontract, worker.billing]).toEqual([[], [], []]);
  expect(labelsOf(worker.inhouse)).toEqual(["工数を入力する"]);
  expect(labelsOf(worker.summary)).toEqual(["今月の社内工数", "製品別・担当者別の時間"]);
});
