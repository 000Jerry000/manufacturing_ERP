import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getCustomerSales } from "@/features/customers/queries";
import * as dashboard from "@/features/dashboard/queries";
import { listInventory, stockValueOf } from "@/features/inventory/queries";
import { inventoryListSchema } from "@/features/inventory/schema";
import { listInvoices, listReceivables } from "@/features/invoices/queries";
import { invoiceListSchema } from "@/features/invoices/schema";
import { listProductionOrders } from "@/features/production/queries";
import { productionListSchema } from "@/features/production/schema";
import { listPurchaseOrders } from "@/features/purchase-orders/queries";
import { purchaseOrderListSchema } from "@/features/purchase-orders/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { REPORTS } from "@/features/reports/definition";
import * as reports from "@/features/reports/queries";
import { REPORT_TABLES } from "@/features/reports/tables";
import { listSalesOrders } from "@/features/sales-orders/queries";
import { salesOrderListSchema } from "@/features/sales-orders/schema";
import { listSales } from "@/features/sales/queries";
import { saleListSchema, salesReturnSchema } from "@/features/sales/schema";
import { createSalesReturn } from "@/features/sales/service";
import { listShippableLines } from "@/features/shipments/queries";
import { cancelShipment } from "@/features/shipments/service";
import { workLogSchema } from "@/features/work-logs/schema";
import { recordWork } from "@/features/work-logs/service";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { type DecimalInput, lineAmount, sum } from "@/lib/money";
import { latestClosingDate } from "@/lib/payment-terms";
import { addCalendarDays, addMonths, monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  accounting,
  approve,
  bill,
  buyer,
  confirmSalesOrder,
  management,
  newCustomer,
  pay,
  planner,
  productWarehouse,
  purchaseTarget,
  receive,
  releasedPlan,
  sales,
  ship,
  stockProduct,
  today,
  workSlot,
} from "../support/flows";

afterAll(() => db.$disconnect());

const PRODUCT = "P00021";
const month = today.slice(0, 7);
const lastMonth = addMonths(month, -1);
const range = { from: addMonths(month, -11), to: month };
const inLastMonth = monthRange(lastMonth).to;
const total = (values: DecimalInput[]) => sum(values).toString();

beforeAll(async () => {
  await stockProduct(PRODUCT);
});

/** 一覧画面と同じ条件の件数 */
const countOf = async (list: Promise<{ total: number }>) => (await list).total;

describe("売上", () => {
  it("月別・得意先別・製品別の合計が、返品と取消を含めて売上の一覧と一致する", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: PRODUCT, quantity: "100", unitPrice: "1500" }],
      monthRange(lastMonth).from,
    );
    await ship(order, ["30"], inLastMonth);
    const current = await ship(order, ["20"], today);
    const cancelled = await ship(order, ["10"], today);
    await cancelShipment(
      accounting,
      { id: cancelled.id, version: (await db.shipment.findUniqueOrThrow({ where: { id: cancelled.id } })).version },
      "誤出荷",
    );
    const sale = await db.sale.findFirstOrThrow({ where: { shipmentId: current.id }, include: { lines: true } });
    await createSalesReturn(
      accounting,
      salesReturnSchema.parse({
        originalId: sale.id,
        salesDate: today,
        warehouseId: productWarehouse.id,
        reason: "きず",
        lines: [{ saleLineId: sale.lines[0]!.id, quantity: "5" }],
      }),
    );

    const [months, customers, products] = await Promise.all([
      reports.salesByMonth(range),
      reports.salesByCustomer(range),
      reports.salesByProduct(range),
    ]);
    const list = await listSales(
      saleListSchema.parse({ from: monthRange(range.from).from, to: monthRange(range.to).to }),
    );
    for (const rows of [months, customers, products]) {
      expect(total(rows.map((row) => row.amount))).toBe(String(list.amount));
      expect(total(rows.map((row) => row.cost))).toBe(String(list.cost));
    }
    // 30 個は先月、今月は 20 個から返品の 5 個を引く。取り消した 10 個は含めない
    expect(customers.find((row) => row.id === customer.id)?.amount.toString()).toBe("67500");
    expect(months).toHaveLength(12);

    const { current: thisMonth, previous, from, to } = await dashboard.monthlySales(today);
    const monthly = await listSales(saleListSchema.parse({ from, to }));
    expect([thisMonth.amount, thisMonth.cost].map(String)).toEqual([monthly.amount, monthly.cost].map(String));
    expect([previous.amount, previous.cost].map(String)).toEqual([months.at(-2)!.amount, months.at(-2)!.cost].map(String));
  });

  it("年度別の合計は、会計年度の期間で絞り込んだ売上の一覧と一致する", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: PRODUCT, quantity: "30", unitPrice: "1000" }],
      addCalendarDays(today, -800),
    );
    // 2 年度前の売上を加えて、途中の年度が抜けないことも確かめる
    await ship(order, ["10"], addCalendarDays(today, -740));
    await ship(order, ["20"], today);
    for (const startMonth of [1, 4]) {
      const years = await reports.salesByYear(startMonth, today);
      expect(years.length).toBeGreaterThanOrEqual(3);
      expect(years.map((row) => row.year)).toEqual(years.map((_, index) => years[0]!.year - index));
      expect(years[0]!.range.from <= month && month <= years[0]!.range.to).toBe(true);
      for (const [index, row] of years.entries()) {
        const list = await listSales(
          saleListSchema.parse({ from: monthRange(row.range.from).from, to: monthRange(row.range.to).to }),
        );
        expect([row.amount, row.cost].map(String), `${row.year}年度`).toEqual([list.amount, list.cost].map(String));
        const before = years[index + 1]?.amount;
        // 進行中の年度は、1 年分の前年度と比べない
        const isComparable = index > 0 && !!before?.gt(0);
        expect(row.growth, `${row.year}年度`).toBe(
          isComparable ? reports.percentOf(row.amount.sub(before!), before!) : "",
        );
      }
    }
    const sold = await getCustomerSales(customer.id, 4, today);
    expect(String(sold.thisMonth.amount)).toBe("20000");
    expect(String(sold.thisYear.amount)).toBe("20000");
    expect(String(sold.lastYear.amount)).toBe("0");
  });

  it("売上を見られる人には売上の表だけを、ほかの分析はレポートの権限がある人だけに出す", () => {
    const allowed = (...permissions: string[]) =>
      Object.entries(REPORTS).flatMap(([key, report]) => (report.allowed(new Set(permissions) as never) ? [key] : []));
    expect(allowed("sales.view")).toEqual(["sales"]);
    expect(allowed("inventory.view")).toEqual([]);
    expect(allowed("reports.view")).toEqual(["management", "sales", "orders", "production", "receivables"]);
    // 原価・勤怠・品質は、それぞれの業務を見られる人が使う
    expect(allowed("costs.view")).toEqual(["labor", "costs"]);
    expect(allowed("attendance.view", "inspections.view")).toEqual(["attendance", "quality"]);
  });

  it("原価と粗利は、原価を見られる人の表にだけ含める", () => {
    const labels = (permissions: ReadonlySet<never>) =>
      REPORT_TABLES["sales-by-month"].columns(permissions).map(([label]) => label);
    expect(labels(new Set())).toEqual(["月", "売上高(円)", "うち返品・値引(円)"]);
    expect(labels(accounting.actor.permissions as ReadonlySet<never>)).toContain("粗利(円)");
  });
});

describe("受注と受注残", () => {
  it("受注残は未出荷の明細と一致し、納期遅れは一覧の絞り込みと一致する", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [
      { product: PRODUCT, quantity: "10", unitPrice: "99.9" },
      { product: PRODUCT, quantity: "7", unitPrice: "200" },
    ]);
    // 1 行目は出荷を終えているため、納期を過ぎていても遅れではない
    await ship(order, ["10", "2"]);
    const past = fromIsoDate(addCalendarDays(today, -3));
    const late = () => countOf(listSalesOrders(salesOrderListSchema.parse({ status: "LATE" })));
    const before = await late();
    await db.salesOrderLine.update({ where: { id: order.lineIds[0]! }, data: { dueDate: past } });
    expect(await late()).toBe(before);
    await db.salesOrderLine.update({ where: { id: order.lineIds[1]! }, data: { dueDate: past } });
    expect(await late()).toBe(before + 1);

    const lines = await reports.backlogLines();
    const shippable = await listShippableLines();
    const expected = total(shippable.map((line) => lineAmount(line.remaining, line.unitPrice)));
    expect(total(lines.map((line) => line.amount))).toBe(expected);
    const customers = await reports.backlogByCustomer(today);
    expect(total(customers.map((row) => row.amount))).toBe(expected);
    expect(total(reports.backlogByDueMonth(lines, today).map((row) => row.amount))).toBe(expected);
    expect(customers.find((row) => row.id === customer.id)).toMatchObject({ orders: 1, nextDueDate: addCalendarDays(today, -3) });
    expect(String(customers.find((row) => row.id === customer.id)!.lateAmount)).toBe("1000");

    const summary = await dashboard.orderSummary(today);
    expect(summary.backlog.toString()).toBe(expected);
    expect(summary.late).toBe(before + 1);
    expect(summary.open).toBe(await countOf(listSalesOrders(salesOrderListSchema.parse({ status: "CONFIRMED" }))));
  });
});

describe("生産", () => {
  it("完成した月は日本時間で決め、必要日までに完成したかを数える", async () => {
    const item = await itemByCode("P00004");
    const before = await reports.productionByMonth(range);
    const complete = async (completedAt: string, dueDate: string) => {
      const id = await releasedPlan(item.id, "5");
      await db.productionOrder.update({
        where: { id },
        data: { status: "COMPLETED", completedAt: new Date(completedAt), completedQuantity: "5", dueDate: fromIsoDate(dueDate) },
      });
    };
    // 先月の末日 23:30 は先月、その 1 時間後は今月になる
    await complete(`${inLastMonth}T23:30:00+09:00`, inLastMonth);
    await complete(`${monthRange(month).from}T00:30:00+09:00`, inLastMonth);
    const after = await reports.productionByMonth(range);
    const change = (index: number) => ({
      completed: after.at(index)!.completed - before.at(index)!.completed,
      onTime: after.at(index)!.onTime - before.at(index)!.onTime,
    });
    expect(change(-2)).toEqual({ completed: 1, onTime: 1 });
    expect(change(-1)).toEqual({ completed: 1, onTime: 0 });
  });

  it("作業時間と不良は、作業実績と一致する", async () => {
    const worker = await db.employee.findFirstOrThrow({ where: { user: null, retirementDate: null } });
    const orderId = await releasedPlan((await itemByCode("P00004")).id, "20");
    const operation = await db.productionOrderOperation.findFirstOrThrow({
      where: { productionOrderId: orderId },
      orderBy: { sequence: "asc" },
    });
    await recordWork(
      planner,
      workLogSchema.parse({
        operationId: operation.id,
        employeeId: worker.id,
        workType: "RUN",
        ...(await workSlot(worker.id, 90)),
        goodQuantity: "8",
        defectQuantity: "2",
        defectCategoryId: (await db.defectCategory.findUniqueOrThrow({ where: { code: "DIMENSION" } })).id,
        complete: "NO",
        notes: "",
      }),
    );
    const logs = await db.workLog.aggregate({
      where: { cancelledAt: null, minutes: { not: null }, workDate: { gte: fromIsoDate(monthRange(range.from).from) } },
      _sum: { minutes: true, goodQuantity: true, defectQuantity: true },
    });
    const [months, processes, defects] = await Promise.all([
      reports.productionByMonth(range),
      reports.productionByProcess(range, today),
      reports.defectsByType(range),
    ]);
    const minutes = (rows: { minutes: number }[]) => rows.reduce((count, row) => count + row.minutes, 0);
    expect(minutes(months)).toBe(logs._sum.minutes);
    expect(minutes(processes)).toBe(logs._sum.minutes);
    expect(total(months.map((row) => row.processed))).toBe(
      total([logs._sum.goodQuantity!, logs._sum.defectQuantity!]),
    );
    expect(total(defects.map((row) => row.quantity))).toBe(total(months.map((row) => row.defects)));
    expect(processes.find((row) => row.id === operation.processId)!.defects.gte(2)).toBe(true);
  });

  it("必要日を過ぎた製造指示の数が、一覧と一致する", async () => {
    const id = await releasedPlan((await itemByCode("P00004")).id, "5");
    const before = (await dashboard.productionSummary(today)).late;
    await db.productionOrder.update({ where: { id }, data: { dueDate: fromIsoDate(addCalendarDays(today, -1)) } });
    const { open, late } = await dashboard.productionSummary(today);
    expect(late).toBe(before + 1);
    expect(late).toBe(await countOf(listProductionOrders(productionListSchema.parse({ status: "LATE" }))));
    expect(open).toBe(await countOf(listProductionOrders(productionListSchema.parse({}))));
  });
});

describe("購買", () => {
  it("仕入高は入荷から返品を引いた合計と一致し、入荷が遅れた発注を数える", async () => {
    const material = await itemByCode("M00033");
    const [created] = await purchasing.orderShortages(buyer, [{ itemId: material.id, quantity: "40" }]);
    await approve(created!.id);
    await receive(created!.id, "10");
    const lateCount = await dashboard.latePurchaseCount(today);
    await db.purchaseOrderLine.updateMany({
      where: { purchaseOrderId: created!.id },
      data: { dueDate: fromIsoDate(addCalendarDays(today, -2)) },
    });
    await receive(created!.id, "5");
    expect(await dashboard.latePurchaseCount(today)).toBe(lateCount + 1);
    expect(await countOf(listPurchaseOrders(purchaseOrderListSchema.parse({ status: "LATE" })))).toBe(lateCount + 1);

    const from = fromIsoDate(monthRange(range.from).from);
    const receipts = await db.goodsReceipt.aggregate({
      where: { cancelledAt: null, receiptDate: { gte: from } },
      _sum: { amount: true },
      _count: true,
    });
    const returns = await db.purchaseReturn.aggregate({
      where: { cancelledAt: null, returnDate: { gte: from } },
      _sum: { amount: true },
    });
    const net = receipts._sum.amount!.sub(returns._sum.amount ?? 0).toString();
    const [months, suppliers] = await Promise.all([reports.purchasesByMonth(range), reports.purchasesBySupplier(range)]);
    expect(total(months.map((row) => row.amount))).toBe(net);
    expect(total(suppliers.map((row) => row.amount))).toBe(net);
    expect(months.reduce((count, row) => count + row.count, 0)).toBe(receipts._count);
    const order = await db.purchaseOrder.findUniqueOrThrow({ where: { id: created!.id }, include: { lines: true } });
    const openBefore = await reports.openPurchaseAmount();
    await purchasing.closePurchaseOrder(buyer, await purchaseTarget(order.id), "残りは不要");
    const line = order.lines[0]!;
    expect(openBefore.sub(await reports.openPurchaseAmount()).toString()).toBe(lineAmount("25", line.unitPrice).toString());
  });
});

describe("在庫", () => {
  it("在庫金額は在庫照会と一致し、過去の月末は入出庫をさかのぼって求める", async () => {
    const items = await reports.stockByItem();
    const value = reports.stockValue(items);
    const list = await listInventory(inventoryListSchema.parse({}), management.actor.permissions);
    expect(value.toString()).toBe(stockValueOf(list).toString());
    const trend = await reports.stockValueTrend(range, value);
    expect(trend.at(-1)!.value.toString()).toBe(value.toString());
    const changed = await db.stockMovement.aggregate({
      where: { movedOn: { gte: fromIsoDate(monthRange(month).from) } },
      _sum: { amount: true },
    });
    expect(trend.at(-2)!.value.toString()).toBe(value.sub(changed._sum.amount ?? 0).round().toString());
    expect(await dashboard.shortItemCount()).toBe(
      (await listInventory(inventoryListSchema.parse({ status: "SHORT" }), management.actor.permissions)).length,
    );
  });

  it("最近出庫した品目は、滞留に含めない", async () => {
    const item = await itemByCode(PRODUCT);
    const { first } = (
      await db.$queryRaw<{ first: Date }[]>`SELECT MIN(moved_on) AS first FROM stock_movements WHERE item_id <> ${item.id}::uuid`
    )[0]!;
    const later = addCalendarDays(first.toISOString().slice(0, 10), reports.SLOW_MOVING_DAYS + 365);
    const slow = await reports.slowMovingStock(addCalendarDays(today, 10));
    expect(slow.some((row) => row.itemId === item.id)).toBe(false);
    const all = await reports.slowMovingStock(later > today ? later : addCalendarDays(today, 365));
    expect(all.length).toBe((await reports.stockByItem()).length);
  });
});

describe("売掛金", () => {
  it("期日からの日数ごとの合計が、売掛金の一覧・請求の一覧と一致する", async () => {
    const customer = await newCustomer();
    const closing = latestClosingDate(today, 31);
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: PRODUCT, quantity: "10", unitPrice: "1000" }],
      addCalendarDays(closing, -20),
    );
    await ship(order, ["10"], addCalendarDays(closing, -5));
    const invoiceId = await bill(customer.id, closing);
    await pay(customer.id, "3000", [[invoiceId, "2000"]]);
    const { dueDate } = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    // 期日から31日が過ぎた日に見たときの金額を確かめる
    const later = addCalendarDays(toIsoDate(dueDate), 31);

    const [aging, receivables] = await Promise.all([reports.receivableAging(later), listReceivables(later)]);
    expect(total(aging.map((row) => row.total))).toBe(total(receivables.map((row) => row.outstanding)));
    const overdue = total(aging.flatMap((row) => row.buckets.slice(1)));
    expect(overdue).toBe(total(receivables.map((row) => row.overdue)));
    expect(aging.find((row) => row.id === customer.id)!.buckets.map(String)).toEqual(["0", "0", "9000", "0", "0"]);

    const summary = await dashboard.receivableSummary(later);
    expect(String(summary.overdue.amount)).toBe(overdue);
    expect(String(summary.open.amount)).toBe(total(receivables.map((row) => row.outstanding)));
    const now = await dashboard.receivableSummary();
    expect(now.open.count).toBe(await countOf(listInvoices(invoiceListSchema.parse({ status: "OPEN" }))));
    expect(now.overdue.count).toBe(await countOf(listInvoices(invoiceListSchema.parse({ status: "OVERDUE" }))));
  });
});

describe("承認を待っている申請", () => {
  it("自分が承認できる申請だけを、種類ごとに数える", async () => {
    const material = await itemByCode("M00033");
    const countFor = async (user: typeof management.actor) =>
      (await dashboard.pendingApprovals(user)).find((row) => row.label === "発注")?.count ?? 0;
    const before = await countFor(management.actor);
    const [created] = await purchasing.orderShortages(buyer, [{ itemId: material.id, quantity: "5" }]);
    await purchasing.requestPurchaseOrderApproval(buyer, await purchaseTarget(created!.id));
    expect(await countFor(management.actor)).toBe(before + 1);
    // 申請した本人の分は、承認の権限があっても数えない
    const permissions = new Set([...buyer.actor.permissions, "purchaseOrders.approve" as const]);
    expect(await countFor({ ...buyer.actor, permissions })).toBe(before);
    expect(await dashboard.pendingApprovals(sales.actor)).toEqual([]);
  });
});
