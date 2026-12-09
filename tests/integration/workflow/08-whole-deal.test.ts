import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getMonthlyAttendance } from "@/features/attendance/queries";
import { listCosts } from "@/features/costs/queries";
import { costListSchema } from "@/features/costs/schema";
import { getUnbilledSales } from "@/features/invoices/queries";
import { listRequestsOf } from "@/features/purchase-requests/queries";
import { getQuotation } from "@/features/quotations/queries";
import { orderFlow } from "@/features/sales-orders/flow";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { listSalesOfOrder } from "@/features/sales/queries";
import type { ActionResult } from "@/lib/action-result";
import { EMPTY_LINE } from "@/lib/document-lines";
import { addCalendarDays, timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { expectReceivable, watchConsistency } from "../../support/consistency";
import {
  accounting,
  buyer,
  management,
  materialWarehouse,
  newCustomer,
  planner,
  positionOf,
  productWarehouse,
  sales,
  shipmentInput,
  warehouse,
} from "../../support/flows";
import { type Person, submit } from "../../support/send";
import { orderOf } from "../../support/shopfloor";
import { targetOf } from "../../support/versions";
import { type Workshop, newWorker, newWorkshop, workday } from "../../support/workshop";

/**
 * 見積から入金までを、7 つのロールが画面と同じ入口から行う、1 件の取引。
 * どの操作も、応答が届かずにもう一度押した場合と同じように、同じ番号で 2 回送る。
 */

const quotations = await import("@/features/quotations/actions");
const orders = await import("@/features/sales-orders/actions");
const production = await import("@/features/production/actions");
const requests = await import("@/features/purchase-requests/actions");
const purchasing = await import("@/features/purchase-orders/actions");
const receipts = await import("@/features/goods-receipts/actions");
const attendance = await import("@/features/attendance/actions");
const work = await import("@/features/work-logs/actions");
const inspections = await import("@/features/inspections/actions");
const shipments = await import("@/features/shipments/actions");
const invoices = await import("@/features/invoices/actions");
const payments = await import("@/features/payments/actions");

const expectConsistent = await watchConsistency();
const at = (time: string) => vi.setSystemTime(timeOn(workday, time));
let shop: Workshop;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("08:00");
  shop = await newWorkshop();
});
afterAll(async () => {
  vi.useRealTimers();
  await db.$disconnect();
});

/** 2 回目は、登録せずに 1 回目と同じ結果を返す */
async function twice<Input, Result>(
  person: Person,
  action: (input: Input, key?: string) => Promise<ActionResult<Result>>,
  input: Input,
): Promise<Result> {
  const key = randomUUID();
  const first = await submit(person, action, input, key);
  if (!first.ok) throw new Error(`${first.error} ${JSON.stringify(first.fieldErrors ?? {})}`);
  expect(await submit(person, action, input, key)).toEqual(first);
  return first.data;
}

it("1 件の取引が、見積から入金まで、二重の登録も食い違いもなくつながる", async () => {
  const customer = await newCustomer({ taxRounding: "FLOOR" });
  const operator = await newWorker("試験 五郎");

  // ---- 営業: 見積 → 受注
  const quotation = await twice(sales, quotations.createQuotationAction, {
    customerId: customer.id,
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
    lines: [{ ...EMPTY_LINE, itemId: shop.shaft, quantity: "40", unit: "個", unitPrice: "2500", discountRate: "2" }],
  });
  await twice(sales, quotations.requestQuotationApprovalAction, await targetOf("quotation", quotation.id));
  await twice(management, quotations.approveQuotationAction, await targetOf("quotation", quotation.id));
  await twice(sales, quotations.submitQuotationAction, { ...(await targetOf("quotation", quotation.id)), submittedOn: workday });
  const { defaultValues } = salesOrderFormPropsFromQuotation((await getQuotation(quotation.id))!);
  const order = await twice(sales, orders.createSalesOrderAction, {
    ...defaultValues,
    lines: defaultValues.lines.map((line) => ({ ...line, dueDate: addCalendarDays(workday, 28) })),
  });
  await twice(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", order.id));
  const lineId = (await getSalesOrder(order.id))!.lines[0]!.id;

  // ---- 生産管理: 計画 → 不足の購買依頼 → 製造指示
  const plan = await twice(planner, production.createProductionOrderAction, {
    itemId: shop.shaft,
    salesOrderLineId: lineId,
    quantity: "40",
    dueDate: addCalendarDays(workday, 20),
    schedule: "BACKWARD",
    baseDate: addCalendarDays(workday, 20),
    priority: "NORMAL",
    departmentId: "",
    managerId: "",
    notes: "",
  });
  await twice(planner, requests.requestShortagesAction, await targetOf("productionOrder", plan.id));
  const request = (await listRequestsOf(plan.id))[0]!;
  await twice(planner, requests.requestPurchaseRequestApprovalAction, await targetOf("purchaseRequest", request.id));
  await twice(planner, production.releaseProductionOrderAction, await targetOf("productionOrder", plan.id));

  // ---- 購買と倉庫: 発注 → 入荷。丸棒 30 本は 2 回に分けて、ボルト 200 個は 1 回で届く
  await twice(buyer, requests.approvePurchaseRequestAction, await targetOf("purchaseRequest", request.id));
  const requested = await db.purchaseRequestLine.findMany({ where: { purchaseRequestId: request.id } });
  await twice(buyer, requests.orderRequestLinesAction, {
    lines: requested.map((line) => ({ id: line.id, supplierId: line.supplierId! })),
  });
  const purchases = await db.purchaseOrder.findMany({
    where: { lines: { some: { requestLine: { purchaseRequestId: request.id } } } },
    include: { lines: true },
  });
  for (const purchase of purchases) {
    await twice(buyer, purchasing.requestPurchaseOrderApprovalAction, await targetOf("purchaseOrder", purchase.id));
    await twice(management, purchasing.approvePurchaseOrderAction, await targetOf("purchaseOrder", purchase.id));
    const [line] = purchase.lines;
    for (const deliveredQuantity of line!.itemId === shop.bar ? ["10", "20"] : ["200"]) {
      await twice(warehouse, receipts.createGoodsReceiptAction, {
        purchaseOrderId: purchase.id,
        orderVersion: (await targetOf("purchaseOrder", purchase.id)).version,
        warehouseId: materialWarehouse.id,
        receiptDate: workday,
        deliveryNoteNumber: "",
        notes: "",
        lines: [{ purchaseOrderLineId: line!.id, deliveredQuantity, rejectedQuantity: "0", rejectReason: "" }],
      });
    }
  }

  // ---- 製造: 出勤 → 出庫 → 2 つの工程 → 検査 → 完成。40 個のうち 1 個は、旋盤で不良になる
  at("08:30");
  await twice(operator, attendance.clockInAction, {});
  const materials = async (quantities: string[]) =>
    (await orderOf(plan.id)).materials.map((line, index) => ({
      materialId: line.id,
      warehouseId: materialWarehouse.id,
      issued: line.issuedQuantity.toString(),
      quantity: quantities[index] ?? "",
    }));
  await twice(operator, production.moveMaterialsAction, {
    productionOrderId: plan.id,
    direction: "ISSUE",
    movedOn: workday,
    lines: await materials(["21", "160"]),
  });
  const [lathe, finishing] = (await orderOf(plan.id)).operations;
  const scrap = await db.defectCategory.findUniqueOrThrow({ where: { code: "DIMENSION" } });
  for (const [operation, from, to, good, defect] of [
    [lathe!, "08:30", "10:30", "39", "1"],
    [finishing!, "10:30", "11:30", "39", ""],
  ] as const) {
    at(from);
    const { id } = await twice(operator, work.startWorkAction, { operationId: operation.id, workType: "RUN" });
    at(to);
    await twice(operator, work.finishWorkAction, {
      ...(await targetOf("workLog", id)),
      breakMinutes: "0",
      goodQuantity: good,
      defectQuantity: defect,
      defectCategoryId: defect ? scrap.id : "",
      complete: "YES",
      notes: "",
    });
  }
  const inspection = await twice(operator, inspections.createInspectionAction, {
    type: "FINAL",
    targetId: plan.id,
    warehouseId: productWarehouse.id,
    inspectionDate: workday,
    inspectorId: operator.employeeId,
    standardId: "",
    quantity: "39",
    notes: "",
    measurements: [
      { standardItemId: "", name: "外径", lowerLimit: "19.98", upperLimit: "20.02", unit: "mm", measuredValue: "20", judgement: "PASS", notes: "" },
    ],
    defects: [],
  });
  await twice(operator, inspections.requestInspectionApprovalAction, await targetOf("inspection", inspection.id));
  await twice(planner, inspections.completeProductionAction, {
    ...(await targetOf("inspection", inspection.id)),
    lines: await materials([]),
  });
  at("17:30");
  await twice(operator, attendance.clockOutAction, {});

  // ---- 倉庫: 2 回に分けて出荷。不良の 1 個は作り直さず、得意先の了解を得て打ち切る
  const target = { orderId: order.id, lineIds: [lineId] };
  await twice(warehouse, shipments.createShipmentAction, await shipmentInput(target, ["20"], { shippedOn: workday }));
  await twice(warehouse, shipments.createShipmentAction, await shipmentInput(target, ["19"], { shippedOn: workday }));
  await twice(sales, orders.closeSalesOrderAction, { ...(await targetOf("salesOrder", order.id)), reason: "39 個で了解を得た" });

  // ---- 経理: 請求 → 2 回の入金。39 × 2,500 円の 2% 引きは 95,550 円、税込で 105,105 円
  const { sales: unbilled } = (await getUnbilledSales(customer.id))!;
  const invoice = await twice(accounting, invoices.createIndividualInvoiceAction, {
    customerId: customer.id,
    issueDate: workday,
    dueDate: addCalendarDays(workday, 30),
    notes: "",
    saleIds: unbilled.map((row) => row.id),
  });
  await expectReceivable(customer.id, "105105");
  for (const amount of ["60000", "45105"]) {
    await twice(accounting, payments.createPaymentAction, {
      customerId: customer.id,
      receivedOn: workday,
      method: "TRANSFER",
      amount,
      feeAmount: "",
      payerName: "",
      notes: "",
      allocations: [{ invoiceId: invoice.id, amount }],
    });
  }
  await expectReceivable(customer.id, "0");

  // ---- 数量: 買った分 = 使った分 + 残り、作った分 = 出荷した分
  const onHand = async (itemId: string) => String((await positionOf(itemId)).onHand);
  expect([await onHand(shop.bar), await onHand(shop.bolt), await onHand(shop.shaft)]).toEqual(["9", "40", "0"]);
  // ---- 伝票: 2 回ずつ送っても、1 件ずつしかない
  const movements = await db.stockMovement.groupBy({
    by: ["type"],
    where: { itemId: { in: [shop.bar, shop.bolt, shop.shaft] } },
    _count: true,
  });
  expect(Object.fromEntries(movements.map((row) => [row.type, row._count]))).toEqual({
    RECEIPT: 3,
    ISSUE: 2,
    PRODUCTION: 1,
    SHIPMENT: 2,
  });
  const where = { customerId: customer.id };
  expect([
    await db.quotation.count({ where }),
    await db.salesOrder.count({ where }),
    await db.productionOrder.count({ where: { salesOrderLineId: lineId } }),
    purchases.length,
    await db.shipment.count({ where }),
    await db.sale.count({ where }),
    await db.invoice.count({ where }),
    await db.payment.count({ where }),
  ]).toEqual([1, 1, 1, 2, 2, 2, 1, 2]);

  // ---- 原価: 材料 21 × 500 + 160 × 20、労務費 120 分 × 3,000 円 + 60 分 × 2,400 円、経費 120 分 × 1,200 円 + 60 分 × 600 円
  const { rows } = await listCosts(costListSchema.parse({ q: (await orderOf(plan.id)).number }));
  const [cost] = rows;
  expect([cost!.actual.material, cost!.actual.labor, cost!.actual.overhead, cost!.profit!].map(String)).toEqual([
    "13700",
    "8400",
    "3000",
    // 販売金額 95,550 円から、実際原価 25,100 円を引く
    "70450",
  ]);
  const day = (await getMonthlyAttendance(operator.employeeId, workday.slice(0, 7)))!.days.find((row) => row.date === workday)!;
  expect(day.totals.workedMinutes).toBe(480);

  // ---- 受注の画面: すべての段階が終わっている
  const steps = orderFlow((await getSalesOrder(order.id))!, await listSalesOfOrder(order.id));
  expect(steps.map((step) => step.label)).toEqual(["見積", "受注", "生産", "出荷", "売上", "請求", "入金"]);
  expect(steps.filter((step) => step.state !== "done").map((step) => step.label)).toEqual([]);
  await expectConsistent();
});
