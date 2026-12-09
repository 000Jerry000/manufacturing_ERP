import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listInvoices } from "@/features/invoices/queries";
import { invoiceListSchema } from "@/features/invoices/schema";
import { paymentSchema } from "@/features/payments/schema";
import { createPayment } from "@/features/payments/service";
import { createPriorSale, removePriorSale, updatePriorSale } from "@/features/prior-sales/service";
import { quotationSchema } from "@/features/quotations/schema";
import * as quotations from "@/features/quotations/service";
import * as reports from "@/features/reports/queries";
import { REPORTS, type ReportSlug, allowedReports, loadReport } from "@/features/reports/reports";
import * as supply from "@/features/reports/supply-queries";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import * as trade from "@/features/reports/trade-queries";
import { adjustStock } from "@/features/inventory/service";
import { getCompanySetting } from "@/features/settings/service";
import { addTotals, workByPeriod } from "@/features/work-logs/summary";
import { fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { type DecimalInput, sum } from "@/lib/money";
import { latestClosingDate } from "@/lib/payment-terms";
import { ALL_PERMISSIONS, type Permission, ROLE_DEFAULTS } from "@/lib/permissions";
import { addCalendarDays, addMonths, monthRange } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  accounting,
  bill,
  confirmSalesOrder,
  management,
  materialWarehouse,
  newCustomer,
  pay,
  productWarehouse,
  releasedPlan,
  sales,
  ship,
  stockProduct,
  today,
  warehouse as warehouseContext,
} from "../support/flows";
import { approveInspection, createInspection, moveAll, orderOf, record } from "../support/shopfloor";
import { newWorkshop } from "../support/workshop";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/server/auth/session", () => ({
  getCurrentUser: async () => session.user,
  getRequestOrigin: async () => ({ ipAddress: null, userAgent: null }),
}));

const { GET: exportTable } = await import("@/app/(app)/reports/export/route");
const { GET: exportReport } = await import("@/app/(app)/reports/[slug]/export/route");

const PRODUCT = "P00001";
const month = today.slice(0, 7);
const range = { from: addMonths(month, -5), to: month };
const days = { from: monthRange(range.from).from, to: monthRange(range.to).to };
const total = (values: DecimalInput[]) => sum(values).toString();
const all = new Set<Permission>(ALL_PERMISSIONS);

const signIn = (permissions: Iterable<Permission>) => {
  session.user = {
    id: management.actor.id,
    name: management.actor.name,
    email: "t@arctech.example",
    employeeId: null,
    isAdmin: false,
    roleNames: [],
    mustChangePassword: false,
    permissions: new Set(permissions),
  };
};

const getTable = (query: string) => exportTable(new Request(`http://localhost/reports/export?${query}`));
const getReport = (slug: string, query = "") =>
  exportReport(new Request(`http://localhost/reports/${slug}/export?${query}`), { params: Promise.resolve({ slug }) });

/** 受注から製造、出荷、請求、入金までを 1 件ずつ用意し、どの帳票にも数字があるようにする */
beforeAll(async () => {
  await stockProduct(PRODUCT);
  const customer = await newCustomer();
  const order = await confirmSalesOrder(customer.id, [{ product: PRODUCT, quantity: "40", unitPrice: "3000" }]);
  const id = await releasedPlan((await itemByCode(PRODUCT)).id, "40", order.lineIds[0]);
  const [first, ...rest] = (await orderOf(id)).operations;
  await record(first!.id, { good: "40", minutes: 180, complete: true });
  for (const operation of rest) await record(operation.id, { good: "40", minutes: 60, complete: true });
  await moveAll(id, "ISSUE");
  const target = { type: "FINAL", targetId: id, warehouseId: productWarehouse.id } as const;
  await approveInspection((await createInspection({ ...target, quantity: "40", defect: "1" })).id);
  await ship(order, ["30"]);
});
afterAll(() => db.$disconnect());
beforeEach(() => signIn(ALL_PERMISSIONS));

describe("導入前の売上と前年比", () => {
  const values = { amount: "1000000", cost: "700000", notes: "旧システムの集計表" };

  it("前年の同じ月に導入前の売上を加えて比べ、今月の増減は求めない", async () => {
    // 初期データと、ほかのテストが計上した売上の、どちらよりも前の月を使う
    const [sale, prior] = await Promise.all([
      db.sale.findFirstOrThrow({ orderBy: { salesDate: "asc" } }),
      db.priorSale.findFirstOrThrow({ orderBy: { month: "asc" } }),
    ]);
    const target = addMonths([sale.salesDate, prior.month].map((date) => toIsoDate(date).slice(0, 7)).toSorted()[0]!, -1);
    const compared = { from: addMonths(target, 12), to: addMonths(target, 12) };
    const [plain] = await reports.salesByMonth({ from: target, to: target });
    await createPriorSale(accounting, { ...values, month: target });
    const row = await db.priorSale.findUniqueOrThrow({ where: { month: fromIsoDate(`${target}-01`) } });
    const [year] = await trade.salesYearOverYear(compared);
    expect(String(year!.previousAmount.sub(plain!.amount))).toBe("1000000");
    expect(String(year!.previousCost.sub(plain!.cost))).toBe("700000");
    // 月別の売上には加えない。出荷や検収から計上した分だけを示す
    expect(String((await reports.salesByMonth({ from: target, to: target }))[0]!.amount)).toBe(String(plain!.amount));

    const rate = { amount: sum([1_200_000]), previousAmount: sum([1_000_000]) };
    expect(trade.growthOf({ ...rate, isCurrent: false })).toBe("20");
    expect(trade.growthOf({ ...rate, isCurrent: true })).toBe("");
    expect(trade.growthOf({ ...rate, previousAmount: sum([]), isCurrent: false })).toBe("");
    const months = await trade.salesYearOverYear(range);
    expect(months.map((item) => item.isCurrent)).toEqual([false, false, false, false, false, true]);
    expect(String(trade.comparableTotal(months).amount)).toBe(
      total(months.filter((item) => !item.isCurrent && item.previousAmount.gt(0)).map((item) => item.amount)),
    );

    // 同じ月は 1 件だけ。売上が 0 円の月に原価だけは登録できない
    await expect(createPriorSale(accounting, { ...values, month: target })).rejects.toThrow("既に登録");
    await expect(
      updatePriorSale(accounting, { id: row.id, version: row.version, amount: "0", cost: "1", notes: "" }),
    ).rejects.toThrow("0円の月");
    await updatePriorSale(accounting, { id: row.id, version: row.version, amount: "1100000", cost: "700000", notes: "" });
    await removePriorSale(accounting, { id: row.id, version: row.version + 1 });
    const logs = await db.auditLog.findMany({ where: { entityId: row.id }, orderBy: { occurredAt: "asc" } });
    expect(logs.map((log) => log.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
    expect(logs.at(-1)!.changes).toMatchObject({ "売上高(円)": { before: expect.stringContaining("1"), after: "" } });
  });

  it("売上を計上し始めたあとの月と、権限のない人の登録は受け付けない", async () => {
    await expect(createPriorSale(accounting, { ...values, month: addMonths(month, 1) })).rejects.toThrow("までの月を入力");
    const viewer = { ...sales, actor: { ...sales.actor, permissions: new Set<Permission>(["sales.view", "sales.edit"]) } };
    await expect(createPriorSale(viewer, { ...values, month: "2020-01" })).rejects.toThrow("権限が必要です");
  });
});

describe("見積の受注率", () => {
  it("提出した月に数え、受注・失注・回答待ちを分ける", async () => {
    const customer = await newCustomer();
    const product = await itemByCode(PRODUCT);
    const create = async () => {
      const { id } = await quotations.createQuotation(
        sales,
        quotationSchema.parse({
          customerId: customer.id,
          salesRepId: "",
          subject: "受注率の試験",
          inquiryDate: "",
          inquiryNotes: "",
          issueDate: today,
          validUntil: addCalendarDays(today, 30),
          deliveryTerms: "",
          deliveryPlace: "",
          paymentTerms: "",
          notes: "",
          internalNotes: "",
          lines: [
            { itemId: product.id, name: "", specification: "", quantity: "10", unit: product.unit, unitPrice: "100", discountRate: "", taxRate: "10", dueDate: "", notes: "" },
          ],
        }),
      );
      const target = async () => ({ id, version: (await db.quotation.findUniqueOrThrow({ where: { id } })).version });
      await quotations.requestQuotationApproval(sales, await target());
      await quotations.approveQuotation(management, await target());
      return { id, target };
    };
    await create(); // 承認しただけの見積は、まだ提出していない
    const waiting = await create();
    await quotations.submitQuotation(sales, await waiting.target(), today);
    const lost = await create();
    await quotations.submitQuotation(sales, await lost.target(), today);
    await quotations.loseQuotation(sales, await lost.target(), "価格が合わなかった");

    const thisMonth = { from: month, to: month };
    const [customers, reps, months, rejected] = await Promise.all([
      trade.quotationsByCustomer(thisMonth),
      trade.quotationsByRep(thisMonth),
      trade.quotationsByMonth(thisMonth),
      trade.lostQuotations(thisMonth),
    ]);
    expect(customers.find((row) => row.id === customer.id)).toMatchObject({ submitted: 2, ordered: 0, lost: 1 });
    for (const rows of [customers, reps]) {
      expect(rows.reduce((count, row) => count + row.submitted, 0)).toBe(months[0]!.submitted);
      expect(total(rows.map((row) => row.submittedAmount))).toBe(String(months[0]!.submittedAmount));
    }
    expect(rejected.find((row) => row.id === lost.id)).toMatchObject({ lostReason: "価格が合わなかった" });
  });
});

describe("基準日の残高", () => {
  const lastMonth = monthRange(addMonths(today.slice(0, 7), -1));
  const asOf = (month: string) => ({ from: month, to: month });

  it("過去の月末を基準にすると、その日までの請求と入金で未回収を求める", async () => {
    const customer = await newCustomer();
    const lines = [{ product: PRODUCT, quantity: "2", unitPrice: "1000" }];
    await ship(await confirmSalesOrder(customer.id, lines, lastMonth.from), ["2"], lastMonth.to);
    const invoiceId = await bill(customer.id, lastMonth.to);
    await pay(customer.id, "1000", [[invoiceId, "1000"]]);
    const agingOf = async (month: string) =>
      (await REPORT_TABLES["receivable-aging"].load(asOf(month))).find((row) => row.id === customer.id);
    const openOf = async (month: string) =>
      (await REPORT_TABLES["open-invoices"].load(asOf(month))).find((row) => row.id === invoiceId);

    // 先月末には、まだ入金がない。今日は、入金した残りだけが残る
    expect(String((await agingOf(lastMonth.from.slice(0, 7)))?.total)).toBe("2200");
    expect((await openOf(lastMonth.from.slice(0, 7)))?.paidAmount.toString()).toBe("0");
    expect(String((await agingOf(today.slice(0, 7)))?.total)).toBe("1200");
    expect((await openOf(today.slice(0, 7)))?.paidAmount.toString()).toBe("1000");
    // 締日より前の月末には、まだ請求していない
    expect(await agingOf(addMonths(today.slice(0, 7), -2))).toBeUndefined();
  });

  it("過去の月末の在庫は、それより後の入出庫を差し引いて評価し、月別の在庫金額と合う", async () => {
    const { bar } = await newWorkshop();
    const adjust = (quantity: string, movedOn: string) =>
      adjustStock({ ...warehouseContext, now: startOfBusinessDay(movedOn) }, {
        itemId: bar,
        warehouseId: materialWarehouse.id,
        direction: "IN",
        quantity,
        movedOn,
        reason: "基準日の在庫の確認",
      });
    await adjust("10", addCalendarDays(lastMonth.from, 3));
    await adjust("5", today);
    const valuation = (month: string) => REPORT_TABLES["stock-valuation"].load(asOf(month));
    const [past, now] = await Promise.all([valuation(lastMonth.from.slice(0, 7)), valuation(today.slice(0, 7))]);
    const later = await db.stockMovement.findMany({ where: { itemId: bar, movedOn: { gt: fromIsoDate(lastMonth.to) } } });
    const before = past.find((row) => row.itemId === bar)!;
    const current = now.find((row) => row.itemId === bar)!;
    expect([before.onHand, current.onHand].map(String)).toEqual(["10", "15"]);
    expect(before.value.toString()).toBe(current.value.sub(sum(later.map((row) => row.amount))).toString());

    // 品目ごとの金額の合計は、月別の在庫金額の月末の値と一致する(品目ごとの端数を除く)
    const turnover = await REPORT_TABLES["stock-turnover"].load(asOf(lastMonth.from.slice(0, 7)));
    const materials = sum(past.filter((row) => row.type === "MATERIAL").map((row) => row.value));
    expect(materials.sub(turnover[0]!.material.closing).abs().lte(past.length)).toBe(true);
  });
});

describe("請求と入金", () => {
  it("回収は、期限を迎えた請求だけを、期限内かどうかに分けて数える", async () => {
    const customer = await newCustomer();
    const lastMonth = monthRange(addMonths(month, -1));
    const lines = [{ product: PRODUCT, quantity: "10", unitPrice: "1000" }];
    await ship(await confirmSalesOrder(customer.id, lines, lastMonth.from), ["10"], lastMonth.to);
    const invoiceId = await bill(customer.id, latestClosingDate(today, 31));
    const { dueDate } = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const due = toIsoDate(dueDate);
    const dueRange = { from: due.slice(0, 7), to: due.slice(0, 7) };
    const find = async (date: string) =>
      (await trade.collectionsByCustomer(dueRange, date)).find((row) => row.id === customer.id);
    expect(await find(due), "支払期限の当日までは数えない").toBeUndefined();

    // 期限から 10 日が過ぎた日に見たとき
    const later = addCalendarDays(due, 10);
    expect(await find(later)).toMatchObject({ invoices: 1, paid: 0, lateDays: 0 });
    expect((await trade.openInvoices(later)).find((row) => row.id === invoiceId)!.lateDays).toBe(10);

    await pay(customer.id, "5000", [[invoiceId, "5000"]]);
    await createPayment(
      { ...accounting, now: startOfBusinessDay(later) },
      paymentSchema.parse({
        customerId: customer.id,
        receivedOn: later,
        method: "TRANSFER",
        amount: "6000",
        feeAmount: "",
        payerName: "",
        notes: "",
        allocations: [{ invoiceId, amount: "6000" }],
      }),
    );
    const row = (await find(later))!;
    expect([row.billed, row.collected, row.onTime].map(String)).toEqual(["11000", "11000", "5000"]);
    expect([row.paid, row.lateDays]).toEqual([1, 10]);
    expect((await trade.openInvoices()).some((item) => item.id === invoiceId)).toBe(false);

    const [months, customers, payments, open] = await Promise.all([
      trade.collectionsByMonth(range),
      trade.collectionsByCustomer(range),
      trade.paymentsIn(range),
      trade.openInvoices(),
    ]);
    expect(String(trade.addCollections(months).billed)).toBe(String(trade.addCollections(customers).billed));
    expect(total(months.map((item) => item.received))).toBe(total(payments.map((item) => item.amount)));
    const listed = await listInvoices(invoiceListSchema.parse({ status: "OPEN" }));
    expect(open).toHaveLength(listed.total);
    const aging = await reports.receivableAging();
    expect(total(open.map((item) => item.totalAmount.sub(item.paidAmount)))).toBe(total(aging.map((item) => item.total)));
  });
});

describe("生産、材料、在庫、原価", () => {
  it("品目別や区分別の合計は、月別の合計や在庫の一覧と一致する", async () => {
    const [months, products, usageMonths, usage] = await Promise.all([
      reports.productionByMonth(range),
      supply.productionByProduct(range),
      supply.materialUsageByMonth(range),
      supply.materialUsageByItem(range),
    ]);
    const completed = months.reduce((count, row) => count + row.completed, 0);
    expect(completed).toBeGreaterThan(0);
    expect(products.reduce((count, row) => count + row.orders, 0)).toBe(completed);
    expect(products.reduce((count, row) => count + row.onTime, 0)).toBe(months.reduce((count, row) => count + row.onTime, 0));
    expect(await supply.lateCompletions(range)).toHaveLength(completed - months.reduce((count, row) => count + row.onTime, 0));
    expect(usage.length).toBeGreaterThan(0);
    expect(total(usage.map((row) => row.amount))).toBe(total(usageMonths.map((row) => row.used)));

    const [valuation, categories, items, turnover] = await Promise.all([
      supply.stockValuation(),
      supply.stockByCategory(),
      reports.stockByItem(),
      supply.stockTurnover(range),
    ]);
    const value = total(valuation.map((row) => row.value));
    expect(value).toBe(String(reports.stockValue(items)));
    expect(total(categories.map((row) => row.value))).toBe(value);
    const last = turnover.at(-1)!;
    expect(String(last.material.closing.add(last.product.closing))).toBe(value);
    // 月末の金額は、次の月の月初の金額になる
    turnover.slice(1).forEach((row, index) => {
      expect(String(row.material.opening)).toBe(String(turnover[index]!.material.closing));
      expect(String(row.product.opening)).toBe(String(turnover[index]!.product.closing));
    });
    // 最初の入出庫より前の月は、端数も残さない。残ると、期間の回転率が高く出る
    const { _min } = await db.stockMovement.aggregate({ _min: { movedOn: true } });
    const firstMonth = toIsoDate(_min.movedOn!).slice(0, 7);
    const early = await supply.stockTurnover({ from: addMonths(firstMonth, -2), to: firstMonth });
    for (const row of early.slice(0, 2)) {
      for (const { opening, closing, used } of [row.material, row.product]) {
        expect([opening, closing, used].map(String), row.month).toEqual(["0", "0", "0"]);
      }
    }
    expect(early[2]!.material.opening.add(early[2]!.product.opening).isZero()).toBe(true);
    const side = { opening: sum([100]), closing: sum([300]), used: sum([500]) };
    expect(supply.turnoverOf(side)).toBe("2.5");
    expect(supply.turnoverOfPeriod([side, { opening: sum([]), closing: sum([]), used: sum([]) }])).toBe("2.5");
    expect(supply.turnoverOf({ ...side, opening: sum([]), closing: sum([]) })).toBe("");
  });

  it("仕入、労務費、粗利も、同じ期間の集計と一致する", async () => {
    const [byMonth, byItem, work, labor, orders, customers, months] = await Promise.all([
      reports.purchasesByMonth(range),
      supply.purchasesByItem(range),
      workByPeriod("MONTH", days),
      supply.laborCostByMonth(range),
      supply.profitByOrder(range),
      supply.profitByCustomer(range),
      reports.salesByMonth(range),
    ]);
    expect(total(byItem.map((row) => row.amount))).toBe(total(byMonth.map((row) => row.amount)));
    expect(total(labor.map((row) => row.labor))).toBe(String(addTotals(work).labor));
    for (const group of ["DEPARTMENT", "EMPLOYEE", "PRODUCT"] as const) {
      expect(total((await supply.laborCostByGroup(group)(range)).map((row) => row.labor)), group).toBe(
        String(addTotals(work).labor),
      );
    }
    expect(orders.length).toBeGreaterThan(0);
    expect(total(customers.map((row) => row.amount))).toBe(total(months.map((row) => row.amount)));
    expect(total(customers.map((row) => row.cost))).toBe(total(months.map((row) => row.cost)));
    const open = await supply.openPurchaseLines();
    expect(total(open.map((row) => row.amount))).toBe(String(await reports.openPurchaseAmount()));
  });
});

describe("帳票の出力", () => {
  const slugs = Object.keys(REPORTS) as ReportSlug[];

  it.each(slugs)("%s を読み込み、Excel と PDF で出力できる", async (slug) => {
    const loaded = await loadReport(slug, range, all);
    expect(loaded.stats.length).toBeGreaterThan(0);
    for (const { label, value } of loaded.stats) expect(value, label).not.toMatch(/NaN|undefined|Infinity/);

    const excel = await getReport(slug, "format=xlsx&period=RECENT_6");
    expect(excel.status).toBe(200);
    expect(excel.headers.get("content-type")).toContain("spreadsheetml");
    expect(new TextDecoder().decode((await excel.arrayBuffer()).slice(0, 2))).toBe("PK");
    const pdf = await getReport(slug, "format=pdf&period=RECENT_6");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
    expect(decodeURIComponent(pdf.headers.get("content-disposition")!)).toContain(`${REPORTS[slug].title}_${today}.pdf`);
  });

  it("表は CSV でも出力し、誰が何を出力したかを記録する", async () => {
    const response = await getTable("table=sales-by-month&period=RECENT_6");
    const text = await response.text();
    const lines = text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain("売上高(円)");
    expect(lines.at(-1)).toContain(`${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`);
    expect(lines.some((line) => line.startsWith("合計")), "CSV には合計を含めない").toBe(false);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "EXPORT" }, orderBy: { occurredAt: "desc" } });
    expect(log).toMatchObject({ entityType: "report", actorId: management.actor.id });
    expect(log.summary).toContain("CSV出力しました(6件)");
    expect((await getCompanySetting()).name).toContain("アークテック製作所");
  });

  it("使えない帳票と表、存在しない指定は拒む", async () => {
    signIn(["inventory.view"]);
    expect((await getReport("labor-cost")).status).toBe(403);
    expect((await getReport("inventory-valuation")).status, "原価を見られない").toBe(403);
    expect((await getReport("low-stock")).status).toBe(200);
    expect((await getTable("table=labor-cost-by-employee")).status).toBe(403);
    expect((await getTable("table=low-stock")).status).toBe(200);
    signIn(["customers.view"]);
    expect((await getReport("low-stock")).status).toBe(403);
    session.user = null;
    expect((await getReport("low-stock")).status).toBe(401);
    signIn(ALL_PERMISSIONS);
    expect((await getReport("constructor")).status).toBe(404);
    expect((await getTable("table=constructor")).status).toBe(404);
  });

  it("原価を見られない人の帳票には、原価・粗利・時間単価につながる列がない", () => {
    const SECRET = /原価|粗利|労務費|評価単価|在庫金額|使用額|仕入高|仕入単価/;
    for (const permission of ["sales.view", "inventory.view", "workLogs.view", "productionOrders.view", "attendance.view"] as const) {
      const permissions = new Set<Permission>([permission]);
      for (const slug of allowedReports(permissions)) {
        for (const key of REPORTS[slug].tables as readonly ReportTableKey[]) {
          const labels = REPORT_TABLES[key].columns(permissions).map(([label]) => label);
          expect(labels.filter((label) => SECRET.test(label)), `${permission}: ${key}`).toEqual([]);
        }
      }
    }
  });

  it("初期のロールには、それぞれの仕事に使う帳票がある", () => {
    const reportsOf = (code: keyof typeof ROLE_DEFAULTS) => allowedReports(new Set(ROLE_DEFAULTS[code].permissions));
    expect(reportsOf("SALES")).toEqual(expect.arrayContaining(["monthly-sales", "quotation-conversion", "order-backlog"]));
    expect(reportsOf("WAREHOUSE")).toContain("low-stock");
    expect(reportsOf("PURCHASING")).toEqual(expect.arrayContaining(["purchasing", "supplier-performance"]));
    expect(reportsOf("ACCOUNTING")).toEqual(expect.arrayContaining(["accounts-receivable", "payment-collection", "profitability"]));
    expect(reportsOf("SALES")).not.toContain("labor-cost");
  });
});
