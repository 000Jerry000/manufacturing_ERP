import { afterAll, describe, expect, test } from "vitest";
import { listLeaveAccounts } from "@/features/attendance/leave-queries";
import { leaveBalanceListSchema } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { calculateActualCosts } from "@/features/costs/queries";
import { loadFlow } from "@/features/dashboard/flow";
import * as dashboard from "@/features/dashboard/queries";
import { countOpenDefects } from "@/features/defect-reports/queries";
import { getPositions } from "@/features/inventory/positions";
import { listBillingTargets } from "@/features/invoices/queries";
import { addWorkTimes, summarizeOrders, summaryPeriod, workTimesBy } from "@/features/order-summary/queries";
import { listPayables } from "@/features/payables/queries";
import { listDelays } from "@/features/production/delay-queries";
import { latePurchaseOrders } from "@/features/purchase-orders/queries";
import { listQuotations } from "@/features/quotations/queries";
import { quotationListSchema } from "@/features/quotations/schema";
import { NOT_ORDERED } from "@/features/replenishment/queries";
import { attendanceByMonth, totalAttendance } from "@/features/reports/operations";
import { REPORTS, type ReportSlug, loadReport } from "@/features/reports/reports";
import { comparableTotal, salesWithPrior, salesYearOverYear } from "@/features/reports/trade-queries";
import { waitingSalesOrders } from "@/features/sales-orders/queries";
import { evaluateSuppliers, evaluationStart } from "@/features/supplier-performance/queries";
import { Prisma } from "@/generated/prisma/client";
import { businessToday, endOfBusinessDay, fromIsoDate, toIsoDate } from "@/lib/format";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { addCalendarDays, addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../../prisma/seed/actors";
import { listHighlights } from "../../prisma/seed/demo/highlights";
import { SIMPLE_FLOW } from "../../prisma/seed/demo/job-shop";
import { DELAYED } from "../../prisma/seed/demo/scenario";
import { MISMATCHES } from "../support/consistency";

afterAll(() => db.$disconnect());

const today = fromIsoDate(businessToday());
const month = businessToday().slice(0, 7);

/** デモの履歴だけで成り立つもの。勤怠を必ず記録し、工程を順に進めている */
const HISTORY_MISMATCHES: Record<string, Prisma.Sql> = {
  "有給休暇の日には、作業実績がない": Prisma.sql`
    SELECT l.id FROM work_logs l
    JOIN attendance_records a ON a.employee_id = l.employee_id AND a.work_date = l.work_date
    WHERE a.type NOT IN ('WORK', 'HALF_LEAVE')`,
  "作業時間は、その日の勤務時間を超えない": Prisma.sql`
    SELECT l.employee_id, l.work_date FROM work_logs l
    JOIN attendance_records a ON a.employee_id = l.employee_id AND a.work_date = l.work_date
    GROUP BY l.employee_id, l.work_date, a.clock_in_at, a.clock_out_at, a.break_minutes
    HAVING SUM(l.minutes) > EXTRACT(EPOCH FROM a.clock_out_at - a.clock_in_at) / 60 - a.break_minutes`,
  "作業の時刻は、出勤から退勤までの間にある": Prisma.sql`
    SELECT l.id FROM work_logs l
    JOIN attendance_records a ON a.employee_id = l.employee_id AND a.work_date = l.work_date
    WHERE l.started_at < a.clock_in_at OR l.ended_at > a.clock_out_at`,
  "次の工程は、前の工程が終わってから始まる": Prisma.sql`
    SELECT b.id FROM production_order_operations a
    JOIN production_order_operations b
      ON b.production_order_id = a.production_order_id AND b.sequence = a.sequence + 1
    WHERE b.started_at < a.completed_at`,
  "指示書の部品構成は、開始予定日に適用している版": Prisma.sql`
    SELECT o.id FROM production_orders o JOIN boms used ON used.id = o.bom_id
    JOIN boms newer ON newer.product_id = o.item_id AND newer.effective_from > used.effective_from
    WHERE newer.effective_from <= o.planned_start AND o.created_at > newer.created_at`,
};

/** どの伝票も、元になった伝票やマスタにつながっている。つながっていない行を返す */
const DISCONNECTED: Record<string, Prisma.Sql> = {
  "見積のない得意先はない": Prisma.sql`
    SELECT code FROM customers c WHERE NOT EXISTS (SELECT 1 FROM quotations q WHERE q.customer_id = c.id)`,
  "受注した見積には受注が 1 件あり、ほかの見積には受注がない": Prisma.sql`
    SELECT q.number FROM quotations q LEFT JOIN sales_orders o ON o.quotation_id = q.id
    GROUP BY q.id HAVING COUNT(o.id) <> CASE WHEN q.status = 'ORDERED' THEN 1 ELSE 0 END`,
  "確定した受注は、昨日の分を除いて、指示書があるか、在庫から出荷する": Prisma.sql`
    SELECT o.number FROM sales_order_lines l JOIN sales_orders o ON o.id = l.sales_order_id
    WHERE o.status IN ('CONFIRMED', 'COMPLETED') AND NOT l.from_stock
      AND o.order_date < (SELECT MAX(order_date) FROM sales_orders)
      AND NOT EXISTS (SELECT 1 FROM production_orders p WHERE p.sales_order_line_id = l.id AND p.status <> 'CANCELLED')`,
  "指示書は、その製品の部品構成を使い、部材はすべて部品構成にある": Prisma.sql`
    SELECT p.number FROM production_orders p LEFT JOIN boms b ON b.id = p.bom_id
    WHERE NOT p.has_own_steps AND (
      b.id IS NULL OR b.product_id <> p.item_id
      OR NOT EXISTS (SELECT 1 FROM production_order_materials m WHERE m.production_order_id = p.id)
      OR EXISTS (
        SELECT 1 FROM production_order_materials m WHERE m.production_order_id = p.id
          AND NOT EXISTS (SELECT 1 FROM bom_lines l WHERE l.bom_id = b.id AND l.component_item_id = m.item_id)
      )
    )`,
  "見積から作った指示書の工程は、外注の分も含めて、見積の工程と同じ": Prisma.sql`
    SELECT p.number FROM production_orders p
    JOIN sales_order_lines l ON l.id = p.sales_order_line_id
    WHERE p.has_own_steps AND (
      SELECT array_agg((o.process_id, o.is_outsourced, o.supplier_id)::text ORDER BY o.sequence)
      FROM production_order_operations o WHERE o.production_order_id = p.id
    ) IS DISTINCT FROM (
      SELECT array_agg((q.process_id, q.is_outsourced, q.supplier_id)::text ORDER BY q.sequence)
      FROM quotation_processes q WHERE q.quotation_line_id = l.quotation_line_id
    )`,
  "使っている材料は、部品構成にあるか、消耗品": Prisma.sql`
    SELECT i.code FROM items i JOIN materials m ON m.item_id = i.id JOIN material_categories c ON c.id = m.category_id
    WHERE i.is_active AND c.code <> 'CONSUMABLE'
      AND NOT EXISTS (SELECT 1 FROM bom_lines l WHERE l.component_item_id = i.id)`,
  "発注のない仕入先はない": Prisma.sql`
    SELECT code FROM suppliers s WHERE NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.supplier_id = s.id)`,
  "仕入の入庫は、どれも発注の入荷": Prisma.sql`
    SELECT s.id FROM stock_movements s
    LEFT JOIN goods_receipt_lines g ON g.id = s.goods_receipt_line_id
    WHERE s.type = 'RECEIPT' AND g.purchase_order_line_id IS NULL`,
  "出荷は、どれも受注の明細を出荷している": Prisma.sql`
    SELECT s.number FROM shipments s WHERE NOT EXISTS (
      SELECT 1 FROM shipment_lines sl JOIN sales_order_lines l ON l.id = sl.sales_order_line_id
      WHERE sl.shipment_id = s.id AND l.sales_order_id = s.sales_order_id
    )`,
  "請求には、同じ得意先の売上がある": Prisma.sql`
    SELECT i.number FROM invoices i WHERE NOT EXISTS (
      SELECT 1 FROM invoice_sales l JOIN sales s ON s.id = l.sale_id
      WHERE l.invoice_id = i.id AND s.customer_id = i.customer_id
    )`,
  "入金は、どれも同じ得意先の請求に充てている": Prisma.sql`
    SELECT p.number FROM payments p WHERE NOT EXISTS (
      SELECT 1 FROM payment_allocations a JOIN invoices i ON i.id = a.invoice_id
      WHERE a.payment_id = p.id AND i.customer_id = p.customer_id
    )`,
};

describe("伝票のつながり", () => {
  test.each(Object.entries(DISCONNECTED))("%s", async (_, sql) => {
    expect(await db.$queryRaw(sql)).toEqual([]);
  });
});

describe("数字のつじつま", () => {
  test.each(Object.entries({ ...MISMATCHES, ...HISTORY_MISMATCHES }))("%s", async (_, sql) => {
    expect(await db.$queryRaw(sql)).toEqual([]);
  });
});

test("確定した原価は、伝票から計算した実際原価と同じ", async () => {
  const confirmed = await db.productionCost.findMany({ where: { cancelledAt: null } });
  expect(confirmed.length).toBeGreaterThan(0);
  const actuals = await calculateActualCosts(
    db,
    confirmed.map((row) => row.productionOrderId),
  );
  for (const row of confirmed) {
    const actual = actuals.get(row.productionOrderId)!;
    expect(
      [row.materialCost, row.laborCost, row.overheadCost, row.outsourcingCost].map(String),
      row.productionOrderId,
    ).toEqual([actual.material, actual.labor, actual.overhead, actual.outsourcing].map(String));
  }
});

test("依頼された件数より多くのデータがある", async () => {
  const minimums: [label: string, count: Promise<number>, minimum: number][] = [
    ["得意先", db.customer.count(), 15],
    ["仕入先", db.supplier.count(), 10],
    ["製品", db.product.count(), 30],
    ["材料", db.material.count(), 40],
    ["社員", db.employee.count(), 20],
    ["見積", db.quotation.count(), 30],
    ["受注", db.salesOrder.count(), 25],
    ["指示書", db.productionOrder.count(), 20],
    ["発注", db.purchaseOrder.count(), 50],
    ["入出庫", db.stockMovement.count(), 100],
    ["請求", db.invoice.count(), 30],
    ["入金", db.payment.count(), 25],
    ["休暇の申請", db.leaveRequest.count(), 30],
  ];
  for (const [label, count, minimum] of minimums) {
    expect(await count, label).toBeGreaterThanOrEqual(minimum);
  }
});

test("昨日までの取引だけがあり、今日の番号はまだ使っていない", async () => {
  expect(await db.salesOrder.count({ where: { orderDate: { gte: today } } })).toBe(0);
  expect(await db.stockMovement.count({ where: { movedOn: { gte: today } } })).toBe(0);
  expect(await db.sale.count({ where: { salesDate: { gte: today } } })).toBe(0);
  expect(await db.payment.count({ where: { receivedOn: { gte: today } } })).toBe(0);
});

test("約束した納期を、ほとんど守っている", async () => {
  const lines = await db.shipmentLine.findMany({ include: { shipment: true, salesOrderLine: true } });
  const late = lines.filter((line) => line.shipment.shippedOn > line.salesOrderLine.dueDate);
  expect(late.length / lines.length).toBeLessThan(0.15);
});

describe("帳票", () => {
  test.each(Object.keys(REPORTS) as ReportSlug[])("%s のすべての表に数字がある", async (slug) => {
    const { rows, stats, charts } = await loadReport(slug, { from: addMonths(month, -5), to: month }, new Set(ALL_PERMISSIONS));
    for (const key of REPORTS[slug].tables) expect(rows[key].length, key).toBeGreaterThan(0);
    for (const { label, value } of stats) expect(value, label).not.toMatch(/NaN|undefined|Infinity/);
    for (const { title, data } of charts) expect(data.length, title).toBeGreaterThan(0);
  });

  test("使い始める前の売上があるため、どの月も前年と比べられる", async () => {
    const rows = await salesYearOverYear({ from: addMonths(month, -11), to: month });
    expect(rows.filter((row) => row.previousAmount.isZero() || row.amount.isZero()).map((row) => row.month)).toEqual(
      // 今月の売上は、月の初めの数日は、まだないことがある
      rows.at(-1)!.amount.isZero() ? [month] : [],
    );
    const total = comparableTotal(rows);
    const growth = total.amount.div(total.previousAmount).toNumber();
    expect(growth).toBeGreaterThan(0.8);
    expect(growth).toBeLessThan(1.5);
  });
});

describe("見積から集計までの、仕事の流れ", () => {
  test("デモは、承認、生産計画、最終検査、出荷、在庫を省いた進め方と、仕事の流れの順のメニューで開く", async () => {
    expect(await db.companySetting.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject(SIMPLE_FLOW);
  });

  test("ホームに並ぶどの段階にも、次にする仕事がある", async () => {
    const flow = await loadFlow(new Set(ALL_PERMISSIONS), SIMPLE_FLOW);
    const steps = Object.values(flow).flat().filter((step) => step.value !== undefined);
    expect(steps.length).toBeGreaterThan(10);
    // 今月の社内工数と支払予定は、月の初めには 0 のことがある
    const counts = steps.filter((step) => step.value!.endsWith("件"));
    expect(counts.filter((step) => !step.isWaiting).map((step) => step.label)).toEqual([]);
  });

  test("在庫と連動しない受注は、作っていないもの、作っているもの、完成したもの、売上にしたものがそろう", async () => {
    const { uninstructed, saleable } = await waitingSalesOrders();
    const unlinked = { linksInventory: false } as const;
    expect(await db.salesOrder.count({ where: { ...unlinked, id: { in: uninstructed } } })).toBeGreaterThan(0);
    expect(saleable.length).toBeGreaterThan(0);
    const statuses = await db.productionOrder.groupBy({ by: ["status"], where: unlinked });
    expect(statuses.map((row) => row.status)).toEqual(
      expect.arrayContaining(["PLANNED", "RELEASED", "IN_PROGRESS", "COMPLETED"]),
    );
    const sold = await db.salesOrder.findMany({
      where: { ...unlinked, status: "COMPLETED" },
      include: { lines: { include: { productionOrders: true } } },
    });
    expect(sold.length).toBeGreaterThanOrEqual(10);
    const late = sold.filter(({ lines }) =>
      lines.some((line) => line.productionOrders.some((row) => row.completedAt! > endOfBusinessDay(toIsoDate(line.dueDate)))),
    );
    expect(late.length / sold.length).toBeLessThan(0.15);
  });

  test("工程ごとに計算した見積は、作成中、確定、提出済がそろう", async () => {
    const rows = await db.quotation.groupBy({ by: ["status"], where: { lines: { some: { processes: { some: {} } } } } });
    expect(rows.map((row) => row.status)).toEqual(expect.arrayContaining(["DRAFT", "APPROVED", "SUBMITTED", "ORDERED"]));
  });

  test("指示書のための発注には、材料の注文書と、支給品を書いた加工依頼書がある", async () => {
    expect(await db.purchaseOrder.count({ where: { type: "MATERIAL", productionOrder: { linksInventory: false } } })).toBeGreaterThan(10);
    expect(await db.purchaseOrder.count({ where: { type: "SUBCONTRACT", suppliedItems: { not: "" } } })).toBeGreaterThan(10);
  });

  test("集計では、段取り、加工、検査の時間に分かれ、ほとんどの受注に利益が出ている", async () => {
    const filter = { q: "", ...summaryPeriod({ from: "", to: "" }) };
    const times = addWorkTimes(await workTimesBy("EMPLOYEE", filter));
    for (const minutes of [times.setup, times.run, times.inspection]) expect(minutes / times.total).toBeGreaterThan(0.02);
    const finished = (await summarizeOrders(filter)).filter((row) => row.profit);
    expect(finished.length).toBeGreaterThan(10);
    expect(finished.filter((row) => row.profit!.gt(0)).length / finished.length).toBeGreaterThan(0.8);
    // 先月に検収した分の支払予定がある
    const payables = await Promise.all([0, 1].map((offset) => listPayables(addMonths(month, offset))));
    expect(payables.flat().length).toBeGreaterThan(0);
  });
});

describe("デモで試せる仕事が残っている", () => {
  test("発表で見せる、8 つの状態の伝票", async () => {
    const highlights = await listHighlights();
    expect(new Set(highlights.map((row) => row.label)).size).toBe(8);
    expect(highlights.filter((row) => row.count === 0)).toEqual([]);
  });

  test("納期を過ぎた受注は、在庫の分だけを出荷し、残りの製造が止まっている", async () => {
    const order = await db.salesOrder.findFirstOrThrow({
      where: { subject: DELAYED.subject },
      include: { lines: { include: { productionOrders: true } } },
    });
    const [line] = order.lines;
    expect([order.status, line!.productionOrders.map((row) => row.status)]).toEqual(["CONFIRMED", ["IN_PROGRESS"]]);
    expect(line!.shippedQuantity.gt(0)).toBe(true);
    expect(line!.dueDate < today).toBe(true);
  });

  test("経営層が承認する申請", async () => {
    const { actor } = await contextFor("management");
    const labels = (await dashboard.pendingApprovals(actor)).filter((row) => row.count > 0).map((row) => row.label);
    expect(labels).toEqual(expect.arrayContaining(["見積", "受注", "棚卸"]));
    const hr = (await dashboard.pendingApprovals((await contextFor("hr")).actor)).filter((row) => row.count > 0);
    expect(hr.map((row) => row.label)).toEqual(expect.arrayContaining(["休暇", "勤怠の修正"]));
    // 承認すると在庫が変わることを確かめられるように、差異のある品目を含める
    const different = await db.stocktakeLine.findMany({
      where: { stocktake: { status: "PENDING" }, NOT: { countedQuantity: { equals: db.stocktakeLine.fields.bookQuantity } } },
    });
    expect(different.length).toBeGreaterThan(0);
  });

  test("どの担当のホームにも、数字と次の仕事がある", async () => {
    const [sales, processes, shipping, purchasing, receipts, billing, staff, attendance] = await Promise.all([
      dashboard.monthlySales(),
      dashboard.processSummary(),
      dashboard.shippingSummary(),
      dashboard.purchasingSummary(),
      dashboard.expectedReceipts(),
      dashboard.billingSummary(),
      dashboard.staffSummary(),
      dashboard.todayAttendance(),
    ]);
    const numbers = {
      先月の売上: sales.previous.amount.toNumber(),
      着手できる工程: processes.ready,
      納期の近い受注: shipping.next.length,
      出荷できる受注: shipping.ready,
      発注待ちの依頼: purchasing.waiting,
      手配の提案: purchasing.suggestions,
      入荷予定: receipts.total,
      締め処理を待つ得意先: billing.count,
      支払期限の近い請求: (await dashboard.dueInvoices()).length,
      打刻もれ: staff.missing,
      今日からの休暇: (await dashboard.upcomingLeaves()).length,
      // 休業日には、誰も出勤しない
      今日の出勤: (await loadCalendar(db)).isWorking(businessToday()) ? attendance.present : 1,
      検収を待つ出荷: await db.shipment.count({ where: { recognition: "ACCEPTANCE", acceptedOn: null, cancelledAt: null } }),
    };
    expect(Object.entries(numbers).filter(([, value]) => value <= 0)).toEqual([]);
    expect((await salesWithPrior({ from: addMonths(month, -11), to: addMonths(month, -1) })).every((row) => row.amount.gt(0))).toBe(true);
  });

  test("期限を過ぎた請求、指示書、発注と、発注点を下回った材料の警告が、担当者に届いている", async () => {
    const alertsOf = async (account: "accounting" | "production" | "purchasing") =>
      db.notification.findMany({
        where: { userId: (await contextFor(account)).actor!.id, category: "ALERT" },
        select: { title: true, readAt: true },
      });
    const [billing, production, purchasing] = await Promise.all([
      alertsOf("accounting"),
      alertsOf("production"),
      alertsOf("purchasing"),
    ]);
    expect(billing.some((row) => row.title.includes("支払期限を過ぎました") && row.readAt === null)).toBe(true);
    // 最近届いた警告は、ほかの通知と同じく、前の日までの分を既読にしている
    expect(production.some((row) => row.title.includes("必要日を過ぎました"))).toBe(true);
    expect(purchasing.some((row) => row.title.includes("納期を過ぎました"))).toBe(true);
    expect(purchasing.some((row) => row.title.includes("発注点を下回りました"))).toBe(true);
    // 最後の日の朝の確認で、期限を過ぎていた発注には、どれも警告がある
    const lastDay = (await loadCalendar(db)).align(addCalendarDays(businessToday(), -1), -1);
    const late = await db.purchaseOrder.findMany({ where: latePurchaseOrders(lastDay), select: { number: true } });
    for (const { number } of late) expect(purchasing.map((row) => row.title)).toContainEqual(expect.stringContaining(number));
  });

  test("まだ手配していない受注、出荷できる製品、締めていない売上", async () => {
    const unplanned = await db.salesOrderLine.count({
      where: { salesOrder: { status: "CONFIRMED" }, fromStock: false, productionOrders: { none: {} } },
    });
    expect(unplanned).toBeGreaterThan(0);
    expect((await listBillingTargets(businessToday())).length).toBeGreaterThan(0);
  });

  test("値引のある受注、期限の切れた見積、差し戻された見積、都度請求", async () => {
    expect(await db.salesOrderLine.count({ where: { discountRate: { gt: 0 } } })).toBeGreaterThan(0);
    const count = async (status: string) => (await listQuotations(quotationListSchema.parse({ status }))).total;
    expect(await count("EXPIRED")).toBe(1);
    expect(await count("REJECTED")).toBe(1);
    expect(await db.invoice.count({ where: { billingType: "INDIVIDUAL" } })).toBeGreaterThan(0);
  });

  test("完成の登録を待つ指示書、遅れの見込み、これから適用する部品構成", async () => {
    const waiting = await db.productionOrder.findMany({
      where: { status: "INSPECTION", inspections: { some: { type: "FINAL", status: "PENDING" } } },
    });
    expect(waiting.length).toBeGreaterThan(0);
    expect((await listDelays(businessToday(), await loadCalendar(db))).length).toBeGreaterThan(0);
    const versions = await db.bom.findMany({ where: { revision: { gt: 1 } } });
    expect(versions.map((row) => row.effectiveFrom > today).toSorted()).toEqual([false, true]);
  });

  test("指示書の担当者と、訂正した作業実績", async () => {
    const unassigned = await db.productionOrderOperation.count({ where: { isOutsourced: false, assigneeId: null } });
    expect(unassigned).toBe(0);
    expect(await db.productionOrder.count({ where: { OR: [{ departmentId: null }, { managerId: null }] } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityType: "workLog", action: "UPDATE" } })).toBeGreaterThan(5);
    // 梱包のトレーは、完成の登録で消費している
    const consumed = { type: "ISSUE", inspectionId: { not: null } } as const;
    expect(await db.stockMovement.count({ where: consumed })).toBeGreaterThan(0);
  });

  test("製造中の指示書と、届いていない材料", async () => {
    expect(await db.productionOrder.count({ where: { status: "IN_PROGRESS" } })).toBeGreaterThan(0);
    expect(await db.productionOrder.count({ where: { status: "PLANNED" } })).toBeGreaterThan(0);
    expect(await db.purchaseOrder.count({ where: latePurchaseOrders(businessToday()) })).toBeGreaterThan(0);
  });

  test("承認待ちと発注待ちの購買依頼、仕入先への返品、倉庫の間の移動", async () => {
    expect(await db.purchaseRequest.count({ where: { status: "PENDING" } })).toBeGreaterThan(0);
    expect(await db.purchaseRequestLine.count({ where: { purchaseRequest: { status: "APPROVED" }, ...NOT_ORDERED } }))
      .toBeGreaterThan(0);
    expect(await db.purchaseReturn.groupBy({ by: ["isReplacement"] })).toHaveLength(2);
    expect(await db.stockMovement.count({ where: { type: "TRANSFER" } })).toBeGreaterThan(2);
  });

  test("時間外の作業、早番と遅番、打刻した休憩、45時間を超えた残業", async () => {
    expect(await db.workLog.count({ where: { overtimeMinutes: { gt: 0 } } })).toBeGreaterThan(20);
    expect(await db.workLog.count({ where: { workType: "REWORK" } })).toBeGreaterThan(5);
    const patterns = await db.employeeShift.findMany({ distinct: ["workPatternId"], include: { workPattern: true } });
    expect(patterns.map((row) => row.workPattern?.code)).toEqual(expect.arrayContaining(["EARLY", "LATE"]));
    expect(await db.attendanceBreak.count()).toBeGreaterThan(50);
    const month = addMonths(businessToday().slice(0, 7), -2);
    const months = await attendanceByMonth({ from: month, to: month });
    expect(months.map((row) => row.overLimit)).toEqual([1]);
    // 遅刻と早退も、勤務の予定と打刻の時刻から求める
    const half = await attendanceByMonth({ from: addMonths(month, -3), to: addMonths(month, 1) });
    expect(totalAttendance(half).lateCount).toBeGreaterThan(5);
    expect(totalAttendance(half).earlyCount).toBeGreaterThan(1);
  });

  test("休暇と勤怠の修正は、承認待ち、承認済み、却下がそろい、残日数を超えない", async () => {
    const leaves = await db.leaveRequest.groupBy({ by: ["status"] });
    expect(leaves.map((row) => row.status).toSorted()).toEqual(expect.arrayContaining(["APPROVED", "PENDING", "REJECTED"]));
    const types = await db.leaveRequest.groupBy({ by: ["type"] });
    expect(types).toHaveLength(3);
    const corrections = await db.attendanceCorrection.groupBy({ by: ["status"] });
    expect(corrections.map((row) => row.status)).toEqual(expect.arrayContaining(["APPROVED", "PENDING"]));
    const accounts = await listLeaveAccounts(leaveBalanceListSchema.parse({}));
    expect(accounts.length).toBeGreaterThanOrEqual(18);
    expect(accounts.filter((row) => row.balance.shortage > 0).map((row) => row.employee.code)).toEqual([]);
  });

  test("原価の単価には、過去の改定と、これから適用する改定がある", async () => {
    const rates = await db.processRate.findMany({ select: { effectiveFrom: true, processId: true } });
    const past = rates.filter((row) => row.effectiveFrom <= today);
    expect(new Set(past.map((row) => row.processId)).size).toBeLessThan(past.length);
    expect(rates.length).toBeGreaterThan(past.length);
    expect(await db.employeeRate.count()).toBeGreaterThan(0);
    expect(await db.costPolicy.count({ where: { overtimePremium: { gt: 0 } } })).toBe(1);
  });

  test("3種類の検査と、合格・特別採用・不合格、改訂した検査基準", async () => {
    const inspections = await db.inspection.groupBy({ by: ["type"], where: { status: "APPROVED" }, _count: true });
    expect(inspections).toHaveLength(3);
    expect(inspections.every((row) => row._count >= 10)).toBe(true);
    expect(await db.inspection.groupBy({ by: ["result"], where: { status: "APPROVED" } })).toHaveLength(3);
    expect(await db.inspection.count({ where: { standardId: { not: null } } })).toBeGreaterThan(50);
    expect(await db.inspectionStandard.count({ where: { revision: { gt: 1 }, retiredAt: null } })).toBeGreaterThan(0);
    expect(await db.inspectionStandard.count({ where: { retiredAt: { not: null } } })).toBeGreaterThan(0);
  });

  test("不適合の報告は、調査中・対策中・完了がそろい、期限を過ぎた対策がある", async () => {
    const reports = await db.defectReport.groupBy({ by: ["status"] });
    expect(reports.map((row) => row.status)).toEqual(expect.arrayContaining(["OPEN", "IN_PROGRESS", "CLOSED"]));
    const { waiting, overdue } = await countOpenDefects();
    expect(waiting).toBeGreaterThan(0);
    expect(overdue).toBeGreaterThan(0);
  });

  test("仕入先の評価は、仕入先によって分かれる", async () => {
    const ratings = new Set((await evaluateSuppliers(evaluationStart("6"))).map((row) => row.rating));
    expect(ratings.size).toBeGreaterThan(1);
  });

  test("在庫はマイナスにならず、不足の品目はわずかしかない", async () => {
    const positions = await getPositions(db);
    expect(positions.filter((row) => row.onHand.isNegative())).toEqual([]);
    expect(positions.filter((row) => row.shortage.gt(0)).length).toBeLessThan(15);
  });
});
