import { expect } from "vitest";
import { getReceivableLedger, listReceivables } from "@/features/invoices/queries";
import { Prisma } from "@/generated/prisma/client";
import { sum } from "@/lib/money";
import { db } from "@/server/db";

/**
 * 伝票の間のつじつま。どの業務を、どの順に行っても成り立つものだけを置く。
 * 食い違っている行を返す問い合わせなので、1 行も返らなければ、つじつまが合っている。
 */
export const MISMATCHES: Record<string, Prisma.Sql> = {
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
  "指示書の出庫済数は、出庫から戻しを引いた数と同じ": Prisma.sql`
    SELECT m.id FROM production_order_materials m
    LEFT JOIN stock_movements s
      ON s.production_order_id = m.production_order_id AND s.item_id = m.item_id AND s.type IN ('ISSUE', 'RETURN')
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
  "確定した原価は、完成か中止した指示書に 1 件ずつある": Prisma.sql`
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
  "同じ人の作業は、時間が重ならない": Prisma.sql`
    SELECT a.id FROM work_logs a
    JOIN work_logs b ON b.employee_id = a.employee_id AND b.id > a.id AND b.cancelled_at IS NULL
      AND b.started_at < a.ended_at AND b.ended_at > a.started_at
    WHERE a.cancelled_at IS NULL`,
  "作業時間は、開始から終了までの時間から休憩を引いた時間と同じ": Prisma.sql`
    SELECT id FROM work_logs
    WHERE cancelled_at IS NULL AND minutes <> EXTRACT(EPOCH FROM ended_at - started_at) / 60 - break_minutes`,
  "在庫数は、どの倉庫、どのロットでもマイナスにならない": Prisma.sql`
    SELECT item_id FROM stock_balances WHERE quantity < 0
    UNION ALL SELECT item_id FROM item_stocks WHERE quantity < 0
    UNION ALL SELECT l.item_id FROM lot_balances b JOIN lots l ON l.id = b.lot_id WHERE b.quantity < 0`,
  "入出庫は、取り消すと元の伝票の分が 0 になり、二重には取り消されない": Prisma.sql`
    SELECT r.id FROM stock_movements r JOIN stock_movements o ON o.id = r.reverses_id
    WHERE r.quantity <> -o.quantity OR (r.item_id, r.warehouse_id) <> (o.item_id, o.warehouse_id)
    UNION ALL
    SELECT MIN(id::text)::uuid FROM stock_movements WHERE reverses_id IS NOT NULL GROUP BY reverses_id HAVING COUNT(*) > 1`,
  // 在庫と連動しない受注、指示書、そのための発注では、入出庫を記録しない
  "出荷の明細ごとの出庫は、出荷した数と同じ": Prisma.sql`
    SELECT l.id FROM shipment_lines l JOIN shipments s ON s.id = l.shipment_id
    JOIN sales_orders o ON o.id = s.sales_order_id AND o.links_inventory
    LEFT JOIN stock_movements m ON m.shipment_line_id = l.id
    GROUP BY l.id, s.cancelled_at
    HAVING COALESCE(-SUM(m.quantity), 0) <> CASE WHEN s.cancelled_at IS NULL THEN l.quantity ELSE 0 END`,
  "入荷の明細ごとの入庫は、受け入れた数と同じ": Prisma.sql`
    SELECT l.id FROM goods_receipt_lines l
    JOIN goods_receipts g ON g.id = l.goods_receipt_id
    JOIN purchase_order_lines p ON p.id = l.purchase_order_line_id AND p.item_id IS NOT NULL
    JOIN purchase_orders h ON h.id = p.purchase_order_id
    LEFT JOIN production_orders o ON o.id = h.production_order_id
    LEFT JOIN stock_movements m ON m.goods_receipt_line_id = l.id AND m.type = 'RECEIPT'
    WHERE COALESCE(o.links_inventory, true)
    GROUP BY l.id, g.cancelled_at
    HAVING COALESCE(SUM(m.quantity), 0) <> CASE WHEN g.cancelled_at IS NULL THEN l.accepted_quantity ELSE 0 END`,
  "指示書の完成数は、完成した製品の入庫と同じ": Prisma.sql`
    SELECT o.id FROM production_orders o
    LEFT JOIN stock_movements m ON m.production_order_id = o.id AND m.type = 'PRODUCTION'
    WHERE o.links_inventory
    GROUP BY o.id HAVING o.completed_quantity <> COALESCE(SUM(m.quantity), 0)`,
  "指示書の完成数は、合格した最終検査の良品数と同じ": Prisma.sql`
    SELECT o.id FROM production_orders o
    LEFT JOIN inspections i ON i.production_order_id = o.id AND i.type = 'FINAL' AND i.status = 'APPROVED'
    WHERE o.links_inventory
    GROUP BY o.id HAVING o.completed_quantity <> COALESCE(SUM(i.quantity - i.defect_quantity), 0)`,
  "受注は、すべて出荷したときだけ、打ち切らずに出荷完了になる": Prisma.sql`
    SELECT o.id FROM sales_orders o JOIN sales_order_lines l ON l.sales_order_id = o.id
    WHERE o.status IN ('CONFIRMED', 'COMPLETED') AND o.close_reason = ''
    GROUP BY o.id HAVING (o.status = 'COMPLETED') <> BOOL_AND(l.shipped_quantity >= l.quantity)`,
  "受注の数より多く出荷していない": Prisma.sql`
    SELECT id FROM sales_order_lines WHERE shipped_quantity > quantity`,
  "発注は、すべて入荷したときだけ、打ち切らずに完了になる": Prisma.sql`
    SELECT o.id FROM purchase_orders o JOIN purchase_order_lines l ON l.purchase_order_id = o.id
    WHERE o.status IN ('ORDERED', 'COMPLETED') AND o.close_reason = ''
    GROUP BY o.id HAVING (o.status = 'COMPLETED') <> BOOL_AND(l.received_quantity >= l.quantity)`,
  "見積、受注、発注、請求の合計は、明細の合計に消費税を加えた額と同じ": Prisma.sql`
    SELECT h.id FROM quotations h JOIN quotation_lines l ON l.quotation_id = h.id
    GROUP BY h.id HAVING h.subtotal <> SUM(l.amount) OR h.total_amount <> h.subtotal + h.tax_amount
    UNION ALL
    SELECT h.id FROM sales_orders h JOIN sales_order_lines l ON l.sales_order_id = h.id
    GROUP BY h.id HAVING h.subtotal <> SUM(l.amount) OR h.total_amount <> h.subtotal + h.tax_amount
    UNION ALL
    SELECT h.id FROM purchase_orders h JOIN purchase_order_lines l ON l.purchase_order_id = h.id
    GROUP BY h.id HAVING h.subtotal <> SUM(l.amount) OR h.total_amount <> h.subtotal + h.tax_amount
    UNION ALL
    SELECT h.id FROM invoices h JOIN invoice_taxes t ON t.invoice_id = h.id
    GROUP BY h.id HAVING h.subtotal <> SUM(t.taxable_amount) OR h.tax_amount <> SUM(t.tax_amount)`,
  "請求の消費税は、税率ごとに 1 回だけ端数を処理した額と同じ": Prisma.sql`
    SELECT t.invoice_id FROM invoice_taxes t JOIN invoices i ON i.id = t.invoice_id
    CROSS JOIN LATERAL (SELECT ABS(t.taxable_amount) * t.tax_rate / 100 AS exact) e
    WHERE ABS(t.tax_amount) <> CASE i.tax_rounding
      WHEN 'FLOOR' THEN FLOOR(e.exact) WHEN 'CEIL' THEN CEIL(e.exact) ELSE ROUND(e.exact) END`,
  "売上の金額と原価は、明細の合計と同じ": Prisma.sql`
    SELECT s.id FROM sales s JOIN sale_lines l ON l.sale_id = s.id
    GROUP BY s.id HAVING s.amount <> SUM(l.amount) OR s.cost <> SUM(l.cost)`,
  "売上は、出荷基準では出荷したとき、検収基準では検収したときに 1 件だけ計上する": Prisma.sql`
    SELECT h.id FROM shipments h LEFT JOIN sales s ON s.shipment_id = h.id AND s.type = 'SALE'
    GROUP BY h.id HAVING COUNT(s.id) FILTER (WHERE s.reverses_id IS NULL) - COUNT(s.id) FILTER (WHERE s.reverses_id IS NOT NULL)
      <> CASE WHEN h.cancelled_at IS NULL AND (h.recognition = 'SHIPMENT' OR h.accepted_on IS NOT NULL) THEN 1 ELSE 0 END`,
  "同じ売上を、2 つの請求に含めていない": Prisma.sql`
    SELECT l.sale_id FROM invoice_sales l JOIN invoices i ON i.id = l.invoice_id AND i.cancelled_at IS NULL
    GROUP BY l.sale_id HAVING COUNT(*) > 1`,
  "入金の消込済額は、消し込んだ額の合計と同じで、入金した額を超えない": Prisma.sql`
    SELECT p.id FROM payments p LEFT JOIN payment_allocations a ON a.payment_id = p.id
    WHERE p.cancelled_at IS NULL
    GROUP BY p.id HAVING p.allocated_amount <> COALESCE(SUM(a.amount), 0) OR p.allocated_amount > p.amount + p.fee_amount`,
  "請求の入金済額は、請求額を超えない": Prisma.sql`
    SELECT id FROM invoices WHERE total_amount > 0 AND paid_amount > total_amount`,
};

async function findMismatches(): Promise<string[]> {
  const found: string[] = [];
  for (const [label, sql] of Object.entries(MISMATCHES)) {
    const rows = await db.$queryRaw<unknown[]>(sql);
    found.push(...rows.map((row) => `${label}: ${JSON.stringify(row)}`));
  }
  return found;
}

/**
 * 残高と合計が、すべての伝票で食い違っていないことを確かめる関数を返す。
 * 準備のために伝票を直接書き換えるテストもあるため、呼び出す前からある食い違いは数えない。
 */
export async function watchConsistency() {
  const known = new Set(await findMismatches());
  return async () => expect((await findMismatches()).filter((row) => !known.has(row))).toEqual([]);
}

/** 売掛金の残高が、台帳・請求・入金のどこから求めても同じになる */
export async function expectReceivable(customerId: string, expected: string) {
  const ledger = await getReceivableLedger(customerId, { from: "", to: "" });
  expect(String(ledger.closing)).toBe(expected);
  const open = await db.invoice.findMany({ where: { customerId, cancelledAt: null } });
  const received = await db.payment.findMany({ where: { customerId, cancelledAt: null } });
  const outstanding = sum(open.map((row) => row.totalAmount.sub(row.paidAmount)));
  const unapplied = sum(received.map((row) => row.amount.add(row.feeAmount).sub(row.allocatedAmount)));
  expect(String(outstanding.sub(unapplied))).toBe(expected);
  const row = (await listReceivables()).find((item) => item.customerId === customerId);
  expect(String(row?.balance ?? 0)).toBe(expected);
}
