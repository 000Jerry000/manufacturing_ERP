import { afterAll, describe, expect, test } from "vitest";
import { listLeaveAccounts } from "@/features/attendance/leave-queries";
import { leaveBalanceListSchema } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { calculateActualCosts } from "@/features/costs/queries";
import { pendingApprovals } from "@/features/dashboard/queries";
import { countOpenDefects } from "@/features/defect-reports/queries";
import { getPositions } from "@/features/inventory/positions";
import { listBillingTargets } from "@/features/invoices/queries";
import { listDelays } from "@/features/production/delay-queries";
import { latePurchaseOrders } from "@/features/purchase-orders/queries";
import { listQuotations } from "@/features/quotations/queries";
import { quotationListSchema } from "@/features/quotations/schema";
import { NOT_ORDERED } from "@/features/replenishment/queries";
import { attendanceByMonth, totalAttendance } from "@/features/reports/operations";
import { REPORTS, type ReportSlug, loadReport } from "@/features/reports/reports";
import { comparableTotal, salesYearOverYear } from "@/features/reports/trade-queries";
import { evaluateSuppliers, evaluationStart } from "@/features/supplier-performance/queries";
import { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../../prisma/seed/actors";

afterAll(() => db.$disconnect());

const today = fromIsoDate(businessToday());

/** 食い違っている行を返す問い合わせ。1 行も返らなければ、つじつまが合っている */
const MISMATCHES: Record<string, Prisma.Sql> = {
  "倉庫ごとの在庫数は、入出庫の合計と同じ": Prisma.sql`
    SELECT item_id, warehouse_id FROM stock_balances b
    FULL JOIN (SELECT item_id, warehouse_id, SUM(quantity) AS total FROM stock_movements GROUP BY 1, 2) m
      USING (item_id, warehouse_id)
    WHERE COALESCE(b.quantity, 0) <> COALESCE(m.total, 0)`,
  "品目の在庫数は、倉庫ごとの在庫数の合計と同じ": Prisma.sql`
    SELECT s.item_id FROM item_stocks s
    LEFT JOIN (SELECT item_id, SUM(quantity) AS total FROM stock_balances GROUP BY 1) b USING (item_id)
    WHERE s.quantity <> COALESCE(b.total, 0)`,
  "受注の出荷済数は、出荷の合計と同じ": Prisma.sql`
    SELECT l.id FROM sales_order_lines l
    LEFT JOIN shipment_lines sl ON sl.sales_order_line_id = l.id
      AND EXISTS (SELECT 1 FROM shipments s WHERE s.id = sl.shipment_id AND s.cancelled_at IS NULL)
    GROUP BY l.id HAVING l.shipped_quantity <> COALESCE(SUM(sl.quantity), 0)`,
  "ロットごとの在庫数は、入出庫の合計と同じ": Prisma.sql`
    SELECT lot_id, warehouse_id FROM lot_balances b
    FULL JOIN (
      SELECT lot_id, warehouse_id, SUM(quantity) AS total FROM stock_movements WHERE lot_id IS NOT NULL GROUP BY 1, 2
    ) m USING (lot_id, warehouse_id)
    WHERE COALESCE(b.quantity, 0) <> COALESCE(m.total, 0)`,
  "製品の在庫数は、ロットごとの在庫数の合計と同じ": Prisma.sql`
    SELECT b.item_id, b.warehouse_id FROM stock_balances b
    JOIN items i ON i.id = b.item_id AND i.type = 'PRODUCT'
    WHERE b.quantity <> COALESCE((
      SELECT SUM(lb.quantity) FROM lot_balances lb JOIN lots l ON l.id = lb.lot_id
      WHERE l.item_id = b.item_id AND lb.warehouse_id = b.warehouse_id
    ), 0)`,
  "発注の入荷済数は、入荷の合計から、代替品を待つ返品を引いた数と同じ": Prisma.sql`
    SELECT l.id FROM purchase_order_lines l
    LEFT JOIN goods_receipt_lines gl ON gl.purchase_order_line_id = l.id
      AND EXISTS (SELECT 1 FROM goods_receipts g WHERE g.id = gl.goods_receipt_id AND g.cancelled_at IS NULL)
    GROUP BY l.id HAVING l.received_quantity <> COALESCE(SUM(gl.accepted_quantity), 0) - COALESCE((
      SELECT SUM(tl.quantity) FROM purchase_return_lines tl
      JOIN purchase_returns t ON t.id = tl.purchase_return_id AND t.cancelled_at IS NULL AND t.is_replacement
      JOIN goods_receipt_lines rl ON rl.id = tl.goods_receipt_line_id
      WHERE rl.purchase_order_line_id = l.id
    ), 0)`,
  "購買依頼の明細には、取り消していない発注が 2 つ以上ない": Prisma.sql`
    SELECT l.request_line_id FROM purchase_order_lines l
    JOIN purchase_orders o ON o.id = l.purchase_order_id AND o.status <> 'CANCELLED'
    WHERE l.request_line_id IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1`,
  "製造指示の出庫済数は、出庫の合計と同じ": Prisma.sql`
    SELECT m.id FROM production_order_materials m
    LEFT JOIN stock_movements s
      ON s.production_order_id = m.production_order_id AND s.item_id = m.item_id AND s.type = 'ISSUE'
    GROUP BY m.id HAVING m.issued_quantity <> COALESCE(-SUM(s.quantity), 0)`,
  "工程の良品数は、作業実績か入荷の合計から、工程内検査の不良を引いた数と同じ": Prisma.sql`
    SELECT o.id FROM production_order_operations o
    LEFT JOIN (
      SELECT operation_id, SUM(good_quantity) AS good FROM work_logs WHERE cancelled_at IS NULL GROUP BY 1
      UNION ALL
      SELECT l.operation_id, SUM(l.received_quantity) FROM purchase_order_lines l
      WHERE l.operation_id IS NOT NULL GROUP BY 1
    ) w ON w.operation_id = o.id
    WHERE o.good_quantity <> COALESCE(w.good, 0) - COALESCE((
      SELECT SUM(i.defect_quantity) FROM inspections i
      WHERE i.operation_id = o.id AND i.type = 'IN_PROCESS' AND i.status = 'APPROVED'
    ), 0)`,
  "検査の不良数は、不良の内訳の合計と同じ": Prisma.sql`
    SELECT i.id FROM inspections i LEFT JOIN inspection_defects d ON d.inspection_id = i.id
    GROUP BY i.id HAVING i.defect_quantity <> COALESCE(SUM(d.quantity), 0)`,
  "作業の労務費は、時間と単価と残業の割増から計算した額と同じ": Prisma.sql`
    SELECT id FROM work_logs WHERE minutes IS NOT NULL
      AND labor_cost <> ROUND((minutes + overtime_minutes * overtime_premium / 100) * labor_rate / 60, 2)`,
  "受注の明細の金額は、数量、単価、値引率から計算した額と同じ": Prisma.sql`
    SELECT id FROM sales_order_lines
    WHERE amount <> TRUNC(quantity * unit_price * (100 - discount_rate) / 100)`,
  "売上の明細は、受注と同じ単価と値引率で計上している": Prisma.sql`
    SELECT l.id FROM sale_lines l
    JOIN shipment_lines s ON s.id = l.shipment_line_id
    JOIN sales_order_lines o ON o.id = s.sales_order_line_id
    WHERE (l.unit_price, l.discount_rate) <> (o.unit_price, o.discount_rate)`,
  "請求の金額は、含まれる売上の合計と同じ": Prisma.sql`
    SELECT i.id FROM invoices i
    JOIN invoice_sales link ON link.invoice_id = i.id
    JOIN sales s ON s.id = link.sale_id
    GROUP BY i.id HAVING i.subtotal <> SUM(s.amount) OR i.total_amount <> i.subtotal + i.tax_amount`,
  "請求の明細の合計は、請求の金額と同じ": Prisma.sql`
    SELECT i.id FROM invoices i LEFT JOIN invoice_lines l ON l.invoice_id = i.id
    GROUP BY i.id HAVING i.subtotal <> COALESCE(SUM(l.amount), 0)`,
  "確定した原価は、完成か中止した製造指示に 1 件ずつある": Prisma.sql`
    SELECT o.id FROM production_orders o
    LEFT JOIN production_costs c ON c.production_order_id = o.id AND c.cancelled_at IS NULL
    GROUP BY o.id HAVING COUNT(c.id) <> CASE
      WHEN o.status = 'COMPLETED' OR (o.status = 'CANCELLED' AND o.started_at IS NOT NULL) THEN 1 ELSE 0 END`,
  "承認した休暇の日数は、登録した勤怠の日数と同じで、承認していない休暇は勤怠にない": Prisma.sql`
    SELECT r.id FROM leave_requests r LEFT JOIN attendance_records a ON a.leave_request_id = r.id
    GROUP BY r.id HAVING CASE WHEN r.status = 'APPROVED' THEN r.days ELSE 0 END
      <> COALESCE(SUM(CASE WHEN a.type = 'HALF_LEAVE' THEN 0.5 WHEN a.id IS NOT NULL THEN 1 END), 0)`,
  "請求の入金済額は、消し込んだ額の合計と同じ": Prisma.sql`
    SELECT i.id FROM invoices i
    LEFT JOIN payment_allocations a ON a.invoice_id = i.id
      AND EXISTS (SELECT 1 FROM payments p WHERE p.id = a.payment_id AND p.cancelled_at IS NULL)
    GROUP BY i.id HAVING i.paid_amount <> COALESCE(SUM(a.amount), 0)`,
  "売掛金の台帳は、請求から入金を引いた額と同じ": Prisma.sql`
    SELECT c.code FROM customers c
    WHERE COALESCE((SELECT SUM(amount) FROM receivable_entries e WHERE e.customer_id = c.id), 0)
      <> COALESCE((SELECT SUM(total_amount) FROM invoices i WHERE i.customer_id = c.id AND i.cancelled_at IS NULL), 0)
       - COALESCE((SELECT SUM(amount + fee_amount) FROM payments p WHERE p.customer_id = c.id AND p.cancelled_at IS NULL), 0)`,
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
  "同じ人の作業は、時間が重ならない": Prisma.sql`
    SELECT a.id FROM work_logs a
    JOIN work_logs b ON b.employee_id = a.employee_id AND b.id > a.id AND b.cancelled_at IS NULL
      AND b.started_at < a.ended_at AND b.ended_at > a.started_at
    WHERE a.cancelled_at IS NULL`,
  "作業時間は、開始から終了までの時間から休憩を引いた時間と同じ": Prisma.sql`
    SELECT id FROM work_logs
    WHERE cancelled_at IS NULL AND minutes <> EXTRACT(EPOCH FROM ended_at - started_at) / 60 - break_minutes`,
  "次の工程は、前の工程が終わってから始まる": Prisma.sql`
    SELECT b.id FROM production_order_operations a
    JOIN production_order_operations b
      ON b.production_order_id = a.production_order_id AND b.sequence = a.sequence + 1
    WHERE b.started_at < a.completed_at`,
  "製造指示の部品構成は、開始予定日に適用している版": Prisma.sql`
    SELECT o.id FROM production_orders o JOIN boms used ON used.id = o.bom_id
    JOIN boms newer ON newer.product_id = o.item_id AND newer.effective_from > used.effective_from
    WHERE newer.effective_from <= o.planned_start AND o.created_at > newer.created_at`,
};

describe("数字のつじつま", () => {
  test.each(Object.entries(MISMATCHES))("%s", async (_, sql) => {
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
    ["製造指示", db.productionOrder.count(), 20],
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
  const month = businessToday().slice(0, 7);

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

describe("デモで試せる仕事が残っている", () => {
  test("経営層が承認する申請", async () => {
    const { actor } = await contextFor("management");
    const labels = (await pendingApprovals(actor)).filter((row) => row.count > 0).map((row) => row.label);
    expect(labels).toEqual(expect.arrayContaining(["見積", "受注", "棚卸"]));
    const hr = (await pendingApprovals((await contextFor("hr")).actor)).filter((row) => row.count > 0);
    expect(hr.map((row) => row.label)).toEqual(expect.arrayContaining(["休暇", "勤怠の修正"]));
    // 承認すると在庫が変わることを確かめられるように、差異のある品目を含める
    const different = await db.stocktakeLine.findMany({
      where: { stocktake: { status: "PENDING" }, NOT: { countedQuantity: { equals: db.stocktakeLine.fields.bookQuantity } } },
    });
    expect(different.length).toBeGreaterThan(0);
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

  test("完成の登録を待つ製造指示、遅れの見込み、これから適用する部品構成", async () => {
    const waiting = await db.productionOrder.findMany({
      where: { status: "INSPECTION", inspections: { some: { type: "FINAL", status: "PENDING" } } },
    });
    expect(waiting.length).toBeGreaterThan(0);
    expect((await listDelays(businessToday(), await loadCalendar(db))).length).toBeGreaterThan(0);
    const versions = await db.bom.findMany({ where: { revision: { gt: 1 } } });
    expect(versions.map((row) => row.effectiveFrom > today).toSorted()).toEqual([false, true]);
  });

  test("製造指示の担当者と、訂正した作業実績", async () => {
    const unassigned = await db.productionOrderOperation.count({ where: { isOutsourced: false, assigneeId: null } });
    expect(unassigned).toBe(0);
    expect(await db.productionOrder.count({ where: { OR: [{ departmentId: null }, { managerId: null }] } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityType: "workLog", action: "UPDATE" } })).toBeGreaterThan(5);
    // 梱包のトレーは、完成の登録で消費している
    const consumed = { type: "ISSUE", inspectionId: { not: null } } as const;
    expect(await db.stockMovement.count({ where: consumed })).toBeGreaterThan(0);
  });

  test("製造中の製造指示と、届いていない材料", async () => {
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
