import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { listDefectReportsForExport } from "@/features/defect-reports/queries";
import { defectReportListSchema } from "@/features/defect-reports/schema";
import { getPositions } from "@/features/inventory/positions";
import { valueOf } from "@/features/inventory/value";
import { listDelays } from "@/features/production/delay-queries";
import { getSuggestions } from "@/features/replenishment/queries";
import { costsIn, laborByGroup } from "@/features/reports/operations";
import { type MonthRange, monthsBetween } from "@/features/reports/period";
import { boundsOf, fillMonths, percentOf, salesByCustomer, salesByMonth, salesByProduct } from "@/features/reports/queries";
import { evaluateSuppliers } from "@/features/supplier-performance/queries";
import { type WorkGroup, workByPeriod } from "@/features/work-logs/summary";
import type { Prisma } from "@/generated/prisma/client";
import type { ItemType } from "@/generated/prisma/enums";
import { businessToday, toIsoDate } from "@/lib/format";
import { Decimal, lineAmount, sum, toDecimal } from "@/lib/money";
import { monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 生産、材料、在庫、購買、原価の、帳票のための集計。
 * 呼び出し側で、帳票ごとの権限(REPORTS)を確認してから使うこと。単価と金額の列は、表の定義で出し分ける。
 */

type Numeric = Prisma.Decimal | null;
const of = (value: Numeric | undefined) => toDecimal(value ?? 0);

const daysOf = (range: MonthRange) => ({ from: monthRange(range.from).from, to: monthRange(range.to).to });

// ---- 生産 --------------------------------------------------

/** 期間内に完成した製造指示を、製品ごとに集計する */
export async function productionByProduct(range: MonthRange) {
  const { startAt, endAt } = boundsOf(range);
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; unit: string; orders: number; on_time: number; planned: Numeric; completed: Numeric; days: Numeric }[]
  >`
    SELECT i.id, i.code, i.name, i.unit, COUNT(*)::int AS orders,
      COUNT(*) FILTER (WHERE (r.completed_at AT TIME ZONE 'Asia/Tokyo')::date <= r.due_date)::int AS on_time,
      SUM(r.quantity) AS planned, SUM(r.completed_quantity) AS completed,
      AVG((r.completed_at AT TIME ZONE 'Asia/Tokyo')::date - (r.started_at AT TIME ZONE 'Asia/Tokyo')::date + 1) AS days
    FROM production_orders r JOIN items i ON i.id = r.item_id
    WHERE r.status = 'COMPLETED' AND r.completed_at >= ${startAt} AND r.completed_at < ${endAt}
    GROUP BY i.id ORDER BY orders DESC, i.code`;
  return rows.map(({ on_time, days, ...row }) => ({
    ...row,
    onTime: on_time,
    planned: of(row.planned),
    completed: of(row.completed),
    /** 着手から完成までの、平均の日数(着手日と完成日を含む) */
    averageDays: days && toDecimal(days).toDecimalPlaces(1),
  }));
}

export type ProductionProduct = Awaited<ReturnType<typeof productionByProduct>>[number];

/** 月ごとの作業時間と標準時間。作業実績を見られない人にも示すため、労務費は含めない */
export const efficiencyByMonth = async (range: MonthRange) =>
  (await workByPeriod("MONTH", daysOf(range))).map(({ bucket, minutes, standard, good, rework }) => ({
    month: bucket.slice(0, 7),
    minutes,
    standard,
    good,
    rework,
  }));

export type EfficiencyMonth = Awaited<ReturnType<typeof efficiencyByMonth>>[number];

/** 必要日を過ぎた、または間に合わない見込みの製造(現在) */
export const currentDelays = async () => listDelays(businessToday(), await loadCalendar(db));

/** 期間内に、必要日より遅れて完成した製造 */
export async function lateCompletions(range: MonthRange) {
  const { startAt, endAt } = boundsOf(range);
  const rows = await db.productionOrder.findMany({
    where: { status: "COMPLETED", completedAt: { gte: startAt, lt: endAt } },
    select: {
      id: true,
      number: true,
      completedQuantity: true,
      dueDate: true,
      completedAt: true,
      item: { select: { code: true, name: true, unit: true } },
      department: { select: { name: true } },
      salesOrderLine: { select: { salesOrder: { select: { number: true, customer: { select: { name: true } } } } } },
    },
    orderBy: [{ completedAt: "desc" }, { number: "desc" }],
  });
  return rows.flatMap((row) => {
    const completedOn = businessToday(row.completedAt!);
    const days = Math.round((Date.parse(completedOn) - Date.parse(toIsoDate(row.dueDate))) / 86_400_000);
    return days > 0 ? [{ ...row, completedOn, days }] : [];
  });
}

export type LateCompletion = Awaited<ReturnType<typeof lateCompletions>>[number];

// ---- 材料 --------------------------------------------------

/** 製造で使った材料。出庫から、戻した分と取り消した分を引く */
export async function materialUsageByItem(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; unit: string; category: string; quantity: Numeric; amount: Numeric; orders: number }[]
  >`
    SELECT i.id, i.code, i.name, i.unit, c.name AS category, -SUM(m.quantity) AS quantity, -SUM(m.amount) AS amount,
      COUNT(DISTINCT m.production_order_id)::int AS orders
    FROM stock_movements m
    JOIN items i ON i.id = m.item_id AND i.type = 'MATERIAL'
    JOIN materials t ON t.item_id = i.id JOIN material_categories c ON c.id = t.category_id
    WHERE m.type IN ('ISSUE', 'RETURN') AND m.moved_on BETWEEN ${start}::date AND ${end}::date
    GROUP BY i.id, c.id HAVING SUM(m.quantity) <> 0 ORDER BY amount DESC, i.code`;
  const total = sum(rows.map((row) => of(row.amount)));
  return rows.map((row) => ({
    ...row,
    quantity: of(row.quantity),
    amount: of(row.amount),
    share: percentOf(of(row.amount), total),
  }));
}

export type MaterialUsage = Awaited<ReturnType<typeof materialUsageByItem>>[number];

/** 月ごとの、材料の使用額と仕入高 */
export async function materialUsageByMonth(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<{ month: string; items: number; orders: number; used: Numeric; received: Numeric }[]>`
    SELECT to_char(m.moved_on, 'YYYY-MM') AS month,
      COUNT(DISTINCT m.item_id) FILTER (WHERE m.type IN ('ISSUE', 'RETURN'))::int AS items,
      COUNT(DISTINCT m.production_order_id) FILTER (WHERE m.type IN ('ISSUE', 'RETURN'))::int AS orders,
      -SUM(m.amount) FILTER (WHERE m.type IN ('ISSUE', 'RETURN')) AS used,
      SUM(m.amount) FILTER (WHERE m.type IN ('RECEIPT', 'PURCHASE_RETURN')) AS received
    FROM stock_movements m JOIN items i ON i.id = m.item_id AND i.type = 'MATERIAL'
    WHERE m.moved_on BETWEEN ${start}::date AND ${end}::date GROUP BY 1`;
  return fillMonths(range, rows, (month, row) => ({
    month,
    items: row?.items ?? 0,
    orders: row?.orders ?? 0,
    used: of(row?.used),
    received: of(row?.received),
  }));
}

export type MaterialMonth = Awaited<ReturnType<typeof materialUsageByMonth>>[number];

// ---- 在庫 --------------------------------------------------

/** 品目ごとの在庫の評価。移動平均の単価と、在庫照会と同じ端数処理を使う */
/**
 * 品目ごとの在庫の評価。基準日(asOf)が今日より前なら、それより後の入出庫を今の在庫から差し引いて、
 * その日の在庫数と金額を求める(月別の在庫金額と同じ求め方で、合計が一致する)。
 */
export async function stockValuation(asOf = businessToday()) {
  const [positions, items, later] = await Promise.all([
    getPositions(db),
    db.item.findMany({
      select: {
        id: true,
        material: { select: { category: { select: { id: true, name: true } } } },
        product: { select: { category: { select: { id: true, name: true } } } },
      },
    }),
    asOf >= businessToday()
      ? []
      : db.$queryRaw<{ item_id: string; quantity: Prisma.Decimal; amount: Prisma.Decimal }[]>`
          SELECT item_id, SUM(quantity) AS quantity, SUM(amount) AS amount
          FROM stock_movements WHERE moved_on > ${asOf}::date GROUP BY item_id`,
  ]);
  const categoryOf = new Map(items.map((item) => [item.id, (item.material ?? item.product)!.category]));
  const laterOf = new Map(later.map((row) => [row.item_id, row]));
  const rows = positions
    .map((row) => {
      const change = laterOf.get(row.itemId);
      const onHand = change ? row.onHand.sub(toDecimal(change.quantity)) : row.onHand;
      const value = change
        ? valueOf(row.onHand, row.unitCost).sub(toDecimal(change.amount)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        : valueOf(row.onHand, row.unitCost);
      return {
        itemId: row.itemId,
        type: row.type,
        category: categoryOf.get(row.itemId)!,
        code: row.code,
        name: row.name,
        unit: row.unit,
        onHand,
        unitCost: change ? (onHand.gt(0) ? value.div(onHand) : toDecimal(0)) : row.unitCost,
        value,
      };
    })
    .filter((row) => row.onHand.gt(0));
  const total = sum(rows.map((row) => row.value));
  return rows
    .map((row) => ({ ...row, share: percentOf(row.value, total) }))
    .toSorted((a, b) => b.value.comparedTo(a.value) || (a.code < b.code ? -1 : 1));
}

export type ValuationRow = Awaited<ReturnType<typeof stockValuation>>[number];

/** 種類と区分ごとの在庫金額。品目ごとの金額と合計が一致する */
export async function stockByCategory(asOf = businessToday()) {
  const groups = Map.groupBy(await stockValuation(asOf), (row) => row.category.id);
  const rows = [...groups.values()].map((items) => ({
    id: items[0]!.category.id,
    name: items[0]!.category.name,
    type: items[0]!.type,
    items: items.length,
    value: sum(items.map((row) => row.value)),
  }));
  const total = sum(rows.map((row) => row.value));
  return rows
    .map((row) => ({ ...row, share: percentOf(row.value, total) }))
    .toSorted((a, b) => b.value.comparedTo(a.value) || (a.name < b.name ? -1 : 1));
}

export type StockCategory = Awaited<ReturnType<typeof stockByCategory>>[number];

type TurnoverSide = {
  /** 月初と月末の在庫金額 */
  opening: Decimal;
  closing: Decimal;
  /** 使った、または出荷した金額 */
  used: Decimal;
};

/**
 * 月ごとの在庫金額と払出額。材料は製造に使った分、製品は出荷した分と、ほかの製品の部材として使った分を払出とする。
 * 月末の金額は、現在の金額から、それより後の入出庫を差し引いてさかのぼる(stockValueTrend と同じ)。
 * さかのぼった金額には評価の端数が残るため、最初の入出庫より前は、在庫がなかったものとして 0 にする。
 */
export async function stockTurnover(range: MonthRange) {
  const { start } = boundsOf(range);
  const [valuation, firsts, rows] = await Promise.all([
    stockValuation(),
    db.$queryRaw<{ type: ItemType; month: string }[]>`
      SELECT i.type, to_char(MIN(m.moved_on), 'YYYY-MM') AS month
      FROM stock_movements m JOIN items i ON i.id = m.item_id GROUP BY 1`,
    db.$queryRaw<{ month: string; type: ItemType; change: Numeric; used: Numeric }[]>`
      SELECT to_char(m.moved_on, 'YYYY-MM') AS month, i.type, SUM(m.amount) AS change,
        -SUM(m.amount) FILTER (WHERE m.type IN ('ISSUE', 'RETURN', 'SHIPMENT', 'SALES_RETURN')) AS used
      FROM stock_movements m JOIN items i ON i.id = m.item_id
      WHERE m.moved_on >= ${start}::date GROUP BY 1, 2`,
  ]);
  const last = businessToday().slice(0, 7);
  const months = monthsBetween({ from: range.from, to: last > range.to ? last : range.to }).toReversed();
  const sideOf = (type: ItemType) => {
    const first = firsts.find((row) => row.type === type)?.month ?? "";
    let closing = sum(valuation.filter((row) => row.type === type).map((row) => row.value));
    const sides = new Map<string, TurnoverSide>();
    for (const month of months) {
      const row = rows.find((item) => item.month === month && item.type === type);
      const opening = month > first ? closing.sub(of(row?.change)) : sum([]);
      sides.set(month, { opening, closing, used: of(row?.used) });
      closing = opening;
    }
    return sides;
  };
  const [material, product] = [sideOf("MATERIAL"), sideOf("PRODUCT")];
  return monthsBetween(range).map((month) => ({ month, material: material.get(month)!, product: product.get(month)! }));
}

export type TurnoverMonth = Awaited<ReturnType<typeof stockTurnover>>[number];

const averageStock = (side: TurnoverSide) => side.opening.add(side.closing).div(2);

/** 在庫回転率(回)。払出額を、月初と月末の平均の在庫金額で割る */
export function turnoverOf(side: TurnoverSide): string {
  const average = averageStock(side);
  return average.lte(0) ? "" : side.used.div(average).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString();
}

/** 期間全体の回転率。期間中の払出額を、月ごとの平均の在庫金額の、さらに平均で割る */
export function turnoverOfPeriod(sides: TurnoverSide[]): string {
  // 使い始める前の月は、在庫がないため除く
  const active = sides.filter((side) => averageStock(side).gt(0));
  if (active.length === 0) return "";
  const average = sum(active.map(averageStock)).div(active.length);
  return sum(active.map((side) => side.used)).div(average).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString();
}

/** 見込みが安全在庫を下回る品目と、発注点を下回った材料。使い始める日の早い順 */
export async function lowStock() {
  const rows = (await getPositions(db)).filter((row) => row.shortage.gt(0) || row.needsReorder);
  return rows.toSorted(
    (a, b) =>
      Number(b.shortage.gt(0)) - Number(a.shortage.gt(0)) ||
      (a.needDate?.getTime() ?? Infinity) - (b.needDate?.getTime() ?? Infinity) ||
      (a.code < b.code ? -1 : 1),
  );
}

export const reorderSuggestions = () => getSuggestions(db, { today: businessToday() });

// ---- 購買 --------------------------------------------------

/** 品目や外注した工程ごとの仕入。仕入高は、入荷した金額から、返品した金額を引いた額 */
export async function purchasesByItem(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<
    { id: string | null; code: string; name: string; unit: string; category: string; receipts: number; quantity: Numeric; amount: Numeric; low: Numeric; high: Numeric }[]
  >`
    SELECT i.id, COALESCE(i.code, '') AS code, COALESCE(i.name, l.name) AS name, COALESCE(i.unit, l.unit) AS unit,
      COALESCE(c.name, CASE WHEN l.operation_id IS NULL THEN 'その他' ELSE '外注加工' END) AS category,
      SUM(v.receipts)::int AS receipts, SUM(v.quantity) AS quantity, SUM(v.amount) AS amount,
      MIN(v.unit_price) AS low, MAX(v.unit_price) AS high
    FROM (
      SELECT rl.purchase_order_line_id AS line_id, 1 AS receipts, rl.accepted_quantity AS quantity, rl.amount, rl.unit_price
      FROM goods_receipt_lines rl JOIN goods_receipts r ON r.id = rl.goods_receipt_id
      WHERE r.cancelled_at IS NULL AND r.receipt_date BETWEEN ${start}::date AND ${end}::date
      UNION ALL
      SELECT rl.purchase_order_line_id, 0, -tl.quantity, -tl.amount, tl.unit_price
      FROM purchase_return_lines tl JOIN purchase_returns t ON t.id = tl.purchase_return_id
      JOIN goods_receipt_lines rl ON rl.id = tl.goods_receipt_line_id
      WHERE t.cancelled_at IS NULL AND t.return_date BETWEEN ${start}::date AND ${end}::date
    ) v
    JOIN purchase_order_lines l ON l.id = v.line_id LEFT JOIN items i ON i.id = l.item_id
    LEFT JOIN materials m ON m.item_id = i.id LEFT JOIN material_categories c ON c.id = m.category_id
    GROUP BY 1, 2, 3, 4, 5 ORDER BY amount DESC, code, name`;
  const total = sum(rows.map((row) => of(row.amount)));
  return rows.map((row) => ({
    ...row,
    quantity: of(row.quantity),
    amount: of(row.amount),
    low: of(row.low),
    high: of(row.high),
    share: percentOf(of(row.amount), total),
  }));
}

export type PurchaseItem = Awaited<ReturnType<typeof purchasesByItem>>[number];

/** 発注済で、まだ入荷していない明細(現在)。納期の早い順 */
export async function openPurchaseLines(today = businessToday()) {
  const lines = await db.purchaseOrderLine.findMany({
    where: { purchaseOrder: { status: "ORDERED" }, receivedQuantity: { lt: db.purchaseOrderLine.fields.quantity } },
    select: {
      id: true,
      name: true,
      unit: true,
      quantity: true,
      receivedQuantity: true,
      unitPrice: true,
      dueDate: true,
      item: { select: { code: true } },
      purchaseOrder: {
        select: { id: true, number: true, type: true, orderDate: true, supplier: { select: { name: true } } },
      },
    },
    orderBy: [{ dueDate: "asc" }, { purchaseOrder: { number: "asc" } }, { lineNumber: "asc" }],
  });
  return lines.map((line) => {
    const remaining = toDecimal(line.quantity.sub(line.receivedQuantity));
    const days = Math.round((Date.parse(today) - Date.parse(toIsoDate(line.dueDate))) / 86_400_000);
    return { ...line, remaining, amount: lineAmount(remaining, line.unitPrice), lateDays: Math.max(0, days) };
  });
}

export type OpenPurchaseLine = Awaited<ReturnType<typeof openPurchaseLines>>[number];

/** 期間内に入荷した明細による、仕入先の評価 */
export const supplierPerformance = (range: MonthRange) => {
  const { from, to } = daysOf(range);
  return evaluateSuppliers(from, null, to);
};

// ---- 労務費と原価 ------------------------------------------

/** 社員や製品ごとの労務費。金額の大きい順 */
export const laborCostByGroup = (group: WorkGroup) => async (range: MonthRange) =>
  (await laborByGroup(group)(range)).toSorted((a, b) => b.labor.comparedTo(a.labor) || (a.code < b.code ? -1 : 1));

/** 月ごとの労務費と、売上高に占める割合 */
export async function laborCostByMonth(range: MonthRange) {
  const [work, sales] = await Promise.all([workByPeriod("MONTH", daysOf(range)), salesByMonth(range)]);
  return work.map((row, index) => ({
    month: row.bucket.slice(0, 7),
    minutes: row.minutes,
    overtime: row.overtime,
    labor: row.labor,
    sales: sales[index]!.amount,
  }));
}

export type LaborCostMonth = Awaited<ReturnType<typeof laborCostByMonth>>[number];

/** 期間内に完成した製造。完成の新しい順 */
export const completedCosts = costsIn;

/** 粗利を求められる、完成した製造。粗利率の低い順 */
export async function profitByOrder(range: MonthRange) {
  const rateOf = (row: { profit: Decimal | null; sales: { amount: Decimal } | null }) =>
    row.sales!.amount.isZero() ? new Decimal(0) : row.profit!.div(row.sales!.amount);
  return (await costsIn(range))
    .filter((row) => row.profit)
    .toSorted((a, b) => rateOf(a).comparedTo(rateOf(b)) || (a.number < b.number ? -1 : 1));
}

type Margin = { amount: Decimal; cost: Decimal; code: string };
const byProfit = (a: Margin, b: Margin) =>
  b.amount.sub(b.cost).comparedTo(a.amount.sub(a.cost)) || (a.code < b.code ? -1 : 1);

/** 計上した売上の粗利。大きい順 */
export const profitByCustomer = async (range: MonthRange) => (await salesByCustomer(range)).toSorted(byProfit);
export const profitByProduct = async (range: MonthRange) => (await salesByProduct(range)).toSorted(byProfit);

// ---- 品質 --------------------------------------------------

/** 期間内に発生した不適合の報告。取り消した報告は含めない */
export async function defectReportsIn(range: MonthRange) {
  const rows = await listDefectReportsForExport(defectReportListSchema.parse(daysOf(range)));
  return rows.filter((row) => row.status !== "CANCELLED");
}

export type DefectReportLine = Awaited<ReturnType<typeof defectReportsIn>>[number];
