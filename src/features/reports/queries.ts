import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { type ItemPosition, getPositions } from "@/features/inventory/positions";
import { type MonthRange, fiscalYearStart, monthsBetween, yearRange } from "@/features/reports/period";
import { getSystemSetting } from "@/features/settings/service";
import { Prisma } from "@/generated/prisma/client";
import type { ItemType } from "@/generated/prisma/enums";
import { businessToday, endOfBusinessDay, fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { Decimal, lineAmount, salesAmount, sum, toDecimal } from "@/lib/money";
import { addCalendarDays, datesBetween, monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 経営分析の集計。呼び出し側で reports.view を確認してから使うこと。原価と粗利の表示には costs.view も必要。
 * 一覧画面の合計と一致するよう、伝票に記録した金額をそのまま合計し、単価から計算し直さない。
 */

type Numeric = Prisma.Decimal | null;
const of = (value: Numeric | undefined) => toDecimal(value ?? 0);

export function boundsOf(range: MonthRange) {
  const start = monthRange(range.from).from;
  const end = monthRange(range.to).to;
  return {
    start: fromIsoDate(start),
    end: fromIsoDate(end),
    /** 日時の列を比べるときの範囲(日本時間の初日 0 時から、末日の翌日 0 時の前まで) */
    startAt: startOfBusinessDay(start),
    endAt: endOfBusinessDay(end),
  };
}

/** 取引のない月も 0 として並べる */
export const fillMonths = <Row extends { month: string }, Result>(
  range: MonthRange,
  rows: Row[],
  toResult: (month: string, row: Row | undefined) => Result,
) => monthsBetween(range).map((month) => toResult(month, rows.find((row) => row.month === month)));

/** 分母が 0 以下(値引だけの行など)では、割合に意味がないため空欄にする */
export const percentOf = (part: Decimal | number, whole: Decimal | number, digits = 1): string => {
  const total = toDecimal(whole);
  return total.lte(0) ? "" : toDecimal(part).mul(100).div(total).toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toString();
};

/** 不良率(%)。1% に満たないことが多いため、小数第 2 位まで求める */
export const defectRateOf = (defects: Decimal | number, whole: Decimal | number) => percentOf(defects, whole, 2);

// ---- 売上 --------------------------------------------------

type SalesAmounts = { amount: Decimal; cost: Decimal };

export async function salesByMonth(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<{ month: string; amount: Numeric; cost: Numeric; adjustments: Numeric }[]>`
    SELECT to_char(sales_date, 'YYYY-MM') AS month, SUM(amount) AS amount, SUM(cost) AS cost,
      SUM(amount) FILTER (WHERE type IN ('RETURN', 'DISCOUNT')) AS adjustments
    FROM sales WHERE sales_date BETWEEN ${start}::date AND ${end}::date GROUP BY 1`;
  return fillMonths(range, rows, (month, row) => ({
    month,
    amount: of(row?.amount),
    cost: of(row?.cost),
    /** 返品と値引。売上高に含めた、負の金額 */
    adjustments: of(row?.adjustments),
  }));
}

export type SalesMonth = Awaited<ReturnType<typeof salesByMonth>>[number];

/** 会計年度ごとの売上。売上のある最初の年度から、今年度(今日まで)までを新しい順に並べる */
export async function salesByYear(fiscalYearStartMonth: number, today = businessToday()) {
  const rows = await db.$queryRaw<{ year: number; amount: Numeric; cost: Numeric; adjustments: Numeric }[]>`
    SELECT EXTRACT(YEAR FROM sales_date - make_interval(months => ${fiscalYearStartMonth - 1}::int))::int AS year,
      SUM(amount) AS amount, SUM(cost) AS cost, SUM(amount) FILTER (WHERE type IN ('RETURN', 'DISCOUNT')) AS adjustments
    FROM sales GROUP BY 1 ORDER BY 1`;
  const current = Number(fiscalYearStart(today.slice(0, 7), fiscalYearStartMonth).slice(0, 4));
  const first = rows[0]?.year ?? current;
  const years = Array.from({ length: Math.max(current, rows.at(-1)?.year ?? current) - first + 1 }, (_, index) => first + index);
  const amountOf = (year: number) => of(rows.find((row) => row.year === year)?.amount);
  return years
    .map((year) => {
      const row = rows.find((item) => item.year === year);
      const previous = amountOf(year - 1);
      return {
        year,
        range: yearRange(year, fiscalYearStartMonth),
        amount: of(row?.amount),
        cost: of(row?.cost),
        adjustments: of(row?.adjustments),
        /** 今年度は途中までの売上のため、1 年分の前年度とは比べない */
        isCurrent: year === current,
        /** 前年度からの増減(%)。前年度の売上がなければ空欄 */
        growth: year === current ? "" : percentOf(amountOf(year).sub(previous), previous),
      };
    })
    .toReversed();
}

export type SalesYear = Awaited<ReturnType<typeof salesByYear>>[number];

export type SalesShare = SalesAmounts & {
  id: string | null;
  code: string;
  name: string;
  share: string;
  /** 返品を差し引いた販売数。得意先や区分のように、品物が混ざる集計では求めない */
  quantity?: Decimal | null;
};

type ShareRow = { id: string | null; code: string; name: string; amount: Numeric; cost: Numeric; quantity?: Numeric };

const withShare = (rows: ShareRow[]) => {
  const total = sum(rows.map((row) => of(row.amount)));
  return rows.map(
    ({ quantity, ...row }): SalesShare => ({
      ...row,
      amount: of(row.amount),
      cost: of(row.cost),
      share: percentOf(of(row.amount), total),
      quantity: quantity ? toDecimal(quantity) : null,
    }),
  );
};

export async function salesByCustomer(range: MonthRange): Promise<SalesShare[]> {
  const { start, end } = boundsOf(range);
  return withShare(
    await db.$queryRaw`
      SELECT c.id, c.code, c.name, SUM(s.amount) AS amount, SUM(s.cost) AS cost
      FROM sales s JOIN customers c ON c.id = s.customer_id
      WHERE s.sales_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY c.id HAVING SUM(s.amount) <> 0 OR SUM(s.cost) <> 0
      ORDER BY amount DESC, c.code`,
  );
}

export async function salesByProduct(range: MonthRange): Promise<SalesShare[]> {
  const { start, end } = boundsOf(range);
  return withShare(
    await db.$queryRaw`
      SELECT i.id, COALESCE(i.code, '') AS code, COALESCE(i.name, '値引') AS name,
        SUM(l.amount) AS amount, SUM(l.cost) AS cost, SUM(l.quantity) FILTER (WHERE i.id IS NOT NULL) AS quantity
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id LEFT JOIN items i ON i.id = l.item_id
      WHERE s.sales_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY i.id HAVING SUM(l.amount) <> 0 OR SUM(l.cost) <> 0
      ORDER BY amount DESC, code`,
  );
}

export async function salesByProductCategory(range: MonthRange): Promise<SalesShare[]> {
  const { start, end } = boundsOf(range);
  return withShare(
    await db.$queryRaw`
      SELECT c.id, COALESCE(c.code, '') AS code, COALESCE(c.name, '値引') AS name,
        SUM(l.amount) AS amount, SUM(l.cost) AS cost
      FROM sale_lines l JOIN sales s ON s.id = l.sale_id
      LEFT JOIN products p ON p.item_id = l.item_id LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE s.sales_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY c.id HAVING SUM(l.amount) <> 0 OR SUM(l.cost) <> 0
      ORDER BY amount DESC, code`,
  );
}

// ---- 受注 --------------------------------------------------

export async function ordersByMonth(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<{ month: string; count: number; amount: Numeric }[]>`
    SELECT to_char(order_date, 'YYYY-MM') AS month, COUNT(*)::int AS count, SUM(subtotal) AS amount
    FROM sales_orders
    WHERE status IN ('CONFIRMED', 'COMPLETED') AND order_date BETWEEN ${start}::date AND ${end}::date GROUP BY 1`;
  return fillMonths(range, rows, (month, row) => ({ month, count: row?.count ?? 0, amount: of(row?.amount) }));
}

export type OrderMonth = Awaited<ReturnType<typeof ordersByMonth>>[number];

/** 確定した受注の、まだ出荷していない分の金額(税抜) */
export async function backlogLines() {
  const lines = await db.salesOrderLine.findMany({
    where: { salesOrder: { status: "CONFIRMED" }, shippedQuantity: { lt: db.salesOrderLine.fields.quantity } },
    select: {
      quantity: true,
      shippedQuantity: true,
      unitPrice: true,
      discountRate: true,
      dueDate: true,
      name: true,
      unit: true,
      lineNumber: true,
      salesOrderId: true,
      salesOrder: {
        select: { number: true, orderDate: true, customer: { select: { id: true, code: true, name: true } } },
      },
      item: { select: { code: true } },
    },
    orderBy: [{ dueDate: "asc" }, { salesOrder: { number: "asc" } }, { lineNumber: "asc" }],
  });
  return lines.map((line) => ({
    key: `${line.salesOrderId}-${line.lineNumber}`,
    orderId: line.salesOrderId,
    number: line.salesOrder.number,
    orderDate: line.salesOrder.orderDate,
    customer: line.salesOrder.customer,
    item: { code: line.item.code, name: line.name, unit: line.unit },
    quantity: toDecimal(line.quantity),
    remaining: toDecimal(line.quantity.sub(line.shippedQuantity)),
    dueDate: toIsoDate(line.dueDate),
    amount: salesAmount(line.quantity.sub(line.shippedQuantity), line),
  }));
}

export type BacklogLine = Awaited<ReturnType<typeof backlogLines>>[number];

export async function backlogByCustomer(today = businessToday()) {
  const groups = Map.groupBy(await backlogLines(), (line) => line.customer.id);
  return [...groups.values()]
    .map((lines) => ({
      ...lines[0]!.customer,
      orders: new Set(lines.map((line) => line.orderId)).size,
      amount: sum(lines.map((line) => line.amount)),
      lateAmount: sum(lines.filter((line) => line.dueDate < today).map((line) => line.amount)),
      nextDueDate: lines.map((line) => line.dueDate).toSorted()[0]!,
    }))
    .toSorted((a, b) => b.amount.comparedTo(a.amount) || (a.code < b.code ? -1 : 1));
}

export type BacklogCustomer = Awaited<ReturnType<typeof backlogByCustomer>>[number];

/** 納期の月ごとの受注残。納期を過ぎた分は、月に関係なく先頭にまとめる */
export function backlogByDueMonth(lines: Pick<BacklogLine, "dueDate" | "amount">[], today = businessToday()) {
  const late = lines.filter((line) => line.dueDate < today);
  const rest = lines.filter((line) => line.dueDate >= today);
  const current = today.slice(0, 7);
  const last = rest.map((line) => line.dueDate.slice(0, 7)).toSorted().at(-1) ?? current;
  const months = monthsBetween({ from: current, to: last }).slice(0, 12);
  const amountOf = (rows: typeof lines) => sum(rows.map((line) => line.amount));
  const later = rest.filter((line) => line.dueDate.slice(0, 7) > months.at(-1)!);
  return [
    { label: "納期遅れ", amount: amountOf(late) },
    ...months.map((month) => ({
      label: `${Number(month.slice(5))}月`,
      amount: amountOf(rest.filter((line) => line.dueDate.startsWith(month))),
    })),
    ...(later.length > 0 ? [{ label: "以降", amount: amountOf(later) }] : []),
  ];
}

// ---- 生産 --------------------------------------------------

export async function productionByMonth(range: MonthRange) {
  const { start, end, startAt, endAt } = boundsOf(range);
  type Row = { month: string; completed?: number; on_time?: number; minutes?: number; processed?: Numeric; defects?: Numeric };
  const [orders, work, inspections] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT to_char(completed_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM') AS month, COUNT(*)::int AS completed,
        COUNT(*) FILTER (WHERE (completed_at AT TIME ZONE 'Asia/Tokyo')::date <= due_date)::int AS on_time
      FROM production_orders
      WHERE status = 'COMPLETED' AND completed_at >= ${startAt} AND completed_at < ${endAt} GROUP BY 1`,
    db.$queryRaw<Row[]>`
      SELECT to_char(work_date, 'YYYY-MM') AS month, SUM(minutes)::int AS minutes,
        SUM(good_quantity + defect_quantity) AS processed, SUM(defect_quantity) AS defects
      FROM work_logs
      WHERE cancelled_at IS NULL AND minutes IS NOT NULL AND work_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1`,
    db.$queryRaw<Row[]>`
      SELECT to_char(inspection_date, 'YYYY-MM') AS month, SUM(defect_quantity) AS defects
      FROM inspections
      WHERE status = 'APPROVED' AND type <> 'RECEIVING' AND inspection_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1`,
  ]);
  const find = (rows: Row[], month: string) => rows.find((row) => row.month === month);
  return monthsBetween(range).map((month) => ({
    month,
    completed: find(orders, month)?.completed ?? 0,
    onTime: find(orders, month)?.on_time ?? 0,
    minutes: find(work, month)?.minutes ?? 0,
    /** 各工程で加工した数の合計。同じ物でも、通った工程の数だけ数える */
    processed: of(find(work, month)?.processed),
    /** 作業中に見つけた不良と、工程内検査・最終検査の不合格 */
    defects: of(find(work, month)?.defects).add(of(find(inspections, month)?.defects)),
  }));
}

export type ProductionMonth = Awaited<ReturnType<typeof productionByMonth>>[number];

export async function productionByProcess(range: MonthRange, today = businessToday()) {
  const { start, end } = boundsOf(range);
  const [rows, calendar] = await Promise.all([
    db.$queryRaw<
      { id: string; name: string; capacity: number; minutes: number; processed: Numeric; defects: Numeric }[]
    >`
      SELECT p.id, p.name, p.daily_capacity_minutes AS capacity,
        COALESCE(w.minutes, 0)::int AS minutes, w.processed, COALESCE(w.defects, 0) + COALESCE(q.defects, 0) AS defects
      FROM processes p
      LEFT JOIN (
        SELECT o.process_id, SUM(l.minutes) AS minutes, SUM(l.good_quantity + l.defect_quantity) AS processed,
          SUM(l.defect_quantity) AS defects
        FROM work_logs l JOIN production_order_operations o ON o.id = l.operation_id
        WHERE l.cancelled_at IS NULL AND l.minutes IS NOT NULL AND l.work_date BETWEEN ${start}::date AND ${end}::date
        GROUP BY o.process_id
      ) w ON w.process_id = p.id
      LEFT JOIN (
        SELECT o.process_id, SUM(i.defect_quantity) AS defects
        FROM inspections i JOIN production_order_operations o ON o.id = i.operation_id
        WHERE i.status = 'APPROVED' AND i.type = 'IN_PROCESS' AND i.inspection_date BETWEEN ${start}::date AND ${end}::date
        GROUP BY o.process_id
      ) q ON q.process_id = p.id
      WHERE NOT p.is_outsourced AND (p.is_active OR w.minutes > 0)
      ORDER BY p.sort_order, p.code`,
    loadCalendar(db),
  ]);
  const lastDay = monthRange(range.to).to;
  // 進行中の月は、今日までの能力と比べる
  const days = datesBetween(monthRange(range.from).from, lastDay < today ? lastDay : today).filter((date) =>
    calendar.isWorking(date),
  ).length;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    minutes: row.minutes,
    capacityMinutes: row.capacity * days,
    processed: of(row.processed),
    defects: of(row.defects),
  }));
}

export type ProductionProcess = Awaited<ReturnType<typeof productionByProcess>>[number];

export async function defectsByType(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<{ id: string; name: string; quantity: Numeric }[]>`
    SELECT c.id, c.name, SUM(quantity) AS quantity FROM (
      SELECT defect_category_id, defect_quantity AS quantity FROM work_logs
      WHERE cancelled_at IS NULL AND minutes IS NOT NULL AND defect_quantity > 0
        AND work_date BETWEEN ${start}::date AND ${end}::date
      UNION ALL
      SELECT d.defect_category_id, d.quantity FROM inspection_defects d JOIN inspections i ON i.id = d.inspection_id
      WHERE i.status = 'APPROVED' AND i.type <> 'RECEIVING' AND i.inspection_date BETWEEN ${start}::date AND ${end}::date
    ) defects JOIN defect_categories c ON c.id = defects.defect_category_id
    GROUP BY c.id ORDER BY quantity DESC, c.sort_order, c.code`;
  const total = sum(rows.map((row) => of(row.quantity)));
  return rows.map((row) => ({ ...row, quantity: of(row.quantity), share: percentOf(of(row.quantity), total) }));
}

export type DefectRow = Awaited<ReturnType<typeof defectsByType>>[number];

// ---- 購買 --------------------------------------------------

/** 仕入高は、入荷した金額から、仕入先へ返品した金額(返品日で集計)を引いた額 */
export async function purchasesByMonth(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<{ month: string; count: number; amount: Numeric }[]>`
    SELECT to_char(date, 'YYYY-MM') AS month, SUM(receipts)::int AS count, SUM(amount) AS amount
    FROM (
      SELECT receipt_date AS date, 1 AS receipts, amount FROM goods_receipts WHERE cancelled_at IS NULL
      UNION ALL
      SELECT return_date, 0, -amount FROM purchase_returns WHERE cancelled_at IS NULL
    ) purchases
    WHERE date BETWEEN ${start}::date AND ${end}::date GROUP BY 1`;
  return fillMonths(range, rows, (month, row) => ({ month, count: row?.count ?? 0, amount: of(row?.amount) }));
}

export type PurchaseMonth = Awaited<ReturnType<typeof purchasesByMonth>>[number];

export async function purchasesBySupplier(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; amount: Numeric; lines: number; on_time: number; rejected: number }[]
  >`
    WITH received AS (
      SELECT r.supplier_id, SUM(l.amount) AS amount, COUNT(*)::int AS lines,
        COUNT(*) FILTER (WHERE r.receipt_date <= p.due_date)::int AS on_time,
        COUNT(*) FILTER (WHERE l.rejected_quantity > 0)::int AS rejected
      FROM goods_receipt_lines l
      JOIN goods_receipts r ON r.id = l.goods_receipt_id
      JOIN purchase_order_lines p ON p.id = l.purchase_order_line_id
      WHERE r.cancelled_at IS NULL AND r.receipt_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY r.supplier_id
    ),
    returned AS (
      SELECT supplier_id, SUM(amount) AS amount FROM purchase_returns
      WHERE cancelled_at IS NULL AND return_date BETWEEN ${start}::date AND ${end}::date
      GROUP BY supplier_id
    )
    SELECT s.id, s.code, s.name, COALESCE(v.amount, 0) - COALESCE(t.amount, 0) AS amount,
      COALESCE(v.lines, 0) AS lines, COALESCE(v.on_time, 0) AS on_time, COALESCE(v.rejected, 0) AS rejected
    FROM suppliers s
    LEFT JOIN received v ON v.supplier_id = s.id
    LEFT JOIN returned t ON t.supplier_id = s.id
    WHERE v.supplier_id IS NOT NULL OR t.supplier_id IS NOT NULL
    ORDER BY amount DESC, s.code`;
  const total = sum(rows.map((row) => of(row.amount)));
  return rows.map(({ on_time, ...row }) => ({
    ...row,
    onTime: on_time,
    amount: of(row.amount),
    share: percentOf(of(row.amount), total),
  }));
}

export type PurchaseSupplier = Awaited<ReturnType<typeof purchasesBySupplier>>[number];

/** 発注済で、まだ入荷していない分の金額(税抜) */
export async function openPurchaseAmount() {
  const lines = await db.purchaseOrderLine.findMany({
    where: { purchaseOrder: { status: "ORDERED" }, receivedQuantity: { lt: db.purchaseOrderLine.fields.quantity } },
    select: { quantity: true, receivedQuantity: true, unitPrice: true },
  });
  return sum(lines.map((line) => lineAmount(line.quantity.sub(line.receivedQuantity), line.unitPrice)));
}

// ---- 在庫 --------------------------------------------------

/** 在庫金額。在庫照会の画面と同じ端数処理にする */
const valueOf = (row: Pick<ItemPosition, "onHand" | "unitCost">) => row.onHand.mul(row.unitCost).toDecimalPlaces(0);

export async function stockByItem() {
  const rows = (await getPositions(db)).filter((row) => row.onHand.gt(0));
  return rows
    .map(({ itemId, type, code, name, unit, onHand, unitCost }) => ({
      itemId,
      type,
      code,
      name,
      unit,
      onHand,
      value: valueOf({ onHand, unitCost }),
    }))
    .toSorted((a, b) => b.value.comparedTo(a.value) || (a.code < b.code ? -1 : 1));
}

export type StockItem = Awaited<ReturnType<typeof stockByItem>>[number];

export const stockValue = (rows: StockItem[], type?: ItemType) =>
  sum(rows.filter((row) => !type || row.type === type).map((row) => row.value));

/** 月末の在庫金額。現在の金額から、それより後の入出庫の金額を差し引いてさかのぼる */
export async function stockValueTrend(range: MonthRange, currentValue: Decimal) {
  const { start } = boundsOf(range);
  const rows = await db.$queryRaw<{ month: string; amount: Numeric }[]>`
    SELECT to_char(moved_on, 'YYYY-MM') AS month, SUM(amount) AS amount
    FROM stock_movements WHERE moved_on >= ${start}::date GROUP BY 1`;
  const changes = new Map(rows.map((row) => [row.month, of(row.amount)]));
  let value = currentValue;
  const trend = monthsBetween(range)
    .toReversed()
    .map((month) => {
      const point = { month, value: value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) };
      value = value.sub(changes.get(month) ?? 0);
      return point;
    });
  return trend.toReversed();
}

/** 業務の基準で決めた日数のあいだ、出庫がない在庫 */
export async function slowMovingStock(today = businessToday()) {
  const [{ slowMovingDays }, items, movements] = await Promise.all([
    getSystemSetting(),
    stockByItem(),
    db.$queryRaw<{ item_id: string; last_out: Date | null; first_moved: Date }[]>`
      SELECT m.item_id,
        MAX(m.moved_on) FILTER (WHERE m.type IN ('ISSUE', 'SHIPMENT') AND m.reverses_id IS NULL AND NOT EXISTS (
          SELECT 1 FROM stock_movements r WHERE r.reverses_id = m.id
        )) AS last_out,
        MIN(m.moved_on) AS first_moved
      FROM stock_movements m GROUP BY m.item_id`,
  ]);
  const limit = addCalendarDays(today, -slowMovingDays);
  return items
    .flatMap((item) => {
      const history = movements.find((row) => row.item_id === item.itemId);
      // 一度も出庫していない品目は、最初に入庫した日から数える
      const since = history && toIsoDate(history.last_out ?? history.first_moved);
      if (!since || since > limit) return [];
      const days = Math.round((fromIsoDate(today).getTime() - fromIsoDate(since).getTime()) / 86_400_000);
      return [{ ...item, lastOut: history.last_out, days }];
    })
    .toSorted((a, b) => b.value.comparedTo(a.value) || (a.code < b.code ? -1 : 1));
}

export type SlowStock = Awaited<ReturnType<typeof slowMovingStock>>[number];

// ---- 売掛金 ------------------------------------------------

export const AGING_BUCKETS = ["期日前", "1〜30日", "31〜60日", "61〜90日", "91日以上"] as const;

/**
 * 基準日(asOf)に入金が残っていた請求。売掛金元帳と同じく、請求は締日、入金は入金日で数える。
 * 取り消した請求と入金は、取り消した日によらず含めない(元帳でも、元の日付で打ち消す)。
 * 今日以降を基準日にすると、今の状態(請求の入金済の額)と同じになる。
 */
export function openInvoicesAsOf(asOf: string) {
  const isPast = asOf < businessToday();
  const until = (column: string) => (isPast ? Prisma.sql`AND ${Prisma.raw(column)} <= ${asOf}::date` : Prisma.empty);
  return Prisma.sql`
    SELECT i.id, i.customer_id, i.number, i.issue_date, i.due_date, i.total_amount,
      COALESCE(paid.amount, 0) AS paid_amount, i.total_amount - COALESCE(paid.amount, 0) AS rest
    FROM invoices i
    LEFT JOIN LATERAL (
      SELECT SUM(a.amount) AS amount FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
      WHERE a.invoice_id = i.id AND p.cancelled_at IS NULL ${until("p.received_on")}
    ) paid ON true
    WHERE i.cancelled_at IS NULL ${until("i.closing_date")} AND i.total_amount > COALESCE(paid.amount, 0)`;
}

/** 基準日に入金が残っていた請求を、支払期日からの日数で分ける */
export async function receivableAging(asOf = businessToday()) {
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; b0: Numeric; b1: Numeric; b2: Numeric; b3: Numeric; b4: Numeric }[]
  >`
    WITH open AS (
      SELECT customer_id, rest, ${asOf}::date - due_date AS days FROM (${openInvoicesAsOf(asOf)}) o
    )
    SELECT c.id, c.code, c.name,
      SUM(rest) FILTER (WHERE days <= 0) AS b0,
      SUM(rest) FILTER (WHERE days BETWEEN 1 AND 30) AS b1,
      SUM(rest) FILTER (WHERE days BETWEEN 31 AND 60) AS b2,
      SUM(rest) FILTER (WHERE days BETWEEN 61 AND 90) AS b3,
      SUM(rest) FILTER (WHERE days > 90) AS b4
    FROM open JOIN customers c ON c.id = open.customer_id GROUP BY c.id ORDER BY SUM(rest) DESC, c.code`;
  return rows.map(({ id, code, name, b0, b1, b2, b3, b4 }) => {
    const buckets = [b0, b1, b2, b3, b4].map(of);
    return { id, code, name, buckets, total: sum(buckets) };
  });
}

export type AgingRow = Awaited<ReturnType<typeof receivableAging>>[number];
