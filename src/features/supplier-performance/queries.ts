import "server-only";
import { getCompanySetting } from "@/features/settings/service";
import { rateSupplier } from "@/features/supplier-performance/rating";
import type { SupplierPerformanceListParams } from "@/features/supplier-performance/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { SupplierCategory } from "@/generated/prisma/enums";
import { businessToday } from "@/lib/format";
import { percentOf, toDecimal } from "@/lib/money";
import { matchesText, toKatakana } from "@/lib/search-text";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 仕入先の評価。期間の中で入荷した明細を対象にする。まだ入荷がなくても、納期を過ぎた発注がある仕入先は含める。
 *
 * - 納期遵守率: 発注の納期までに入荷した明細の割合
 * - 不良率: 納品された金額のうち、受入時の返品、受入検査の不合格、受け入れたあとの返品になった割合
 *   (単位の異なる品物を足し合わせるため、数量ではなく金額で計算する)
 *
 * 呼び出し側で purchaseOrders.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要。
 */

type Numeric = Prisma.Decimal | null;

type PerformanceRow = {
  id: string;
  code: string;
  name: string;
  name_kana: string;
  category: SupplierCategory;
  lines: number;
  on_time: number;
  late_days: Numeric;
  lead_days: Numeric;
  delivered: Numeric;
  defective: Numeric;
  defect_lines: number;
  amount: Numeric;
  overdue: number;
};

export const evaluationStart = (months: string, today = businessToday()) =>
  `${addMonths(today.slice(0, 7), 1 - Number(months))}-01`;

/** to を省略すると、今日までを評価する。納期を過ぎた発注残は、期間に関係なく現在の数を返す */
export async function evaluateSuppliers(from: string, supplierId: string | null = null, to = businessToday()) {
  const today = businessToday();
  const [setting, rows] = await Promise.all([
    getCompanySetting(),
    db.$queryRaw<PerformanceRow[]>`
      WITH received AS (
        SELECT r.supplier_id, r.receipt_date, o.order_date, l.due_date, rl.unit_price, rl.delivered_quantity, rl.amount,
          rl.rejected_quantity
            + COALESCE((SELECT SUM(i.defect_quantity) FROM inspections i
                WHERE i.goods_receipt_line_id = rl.id AND i.status = 'APPROVED'), 0)
            + COALESCE((SELECT SUM(tl.quantity) FROM purchase_return_lines tl
                JOIN purchase_returns t ON t.id = tl.purchase_return_id AND t.cancelled_at IS NULL
                WHERE tl.goods_receipt_line_id = rl.id), 0) AS defects
        FROM goods_receipt_lines rl
        JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
        JOIN purchase_order_lines l ON l.id = rl.purchase_order_line_id
        JOIN purchase_orders o ON o.id = l.purchase_order_id
        WHERE r.receipt_date BETWEEN ${from}::date AND ${to}::date
      ),
      overdue AS (
        SELECT o.supplier_id, COUNT(*)::int AS lines
        FROM purchase_order_lines l JOIN purchase_orders o ON o.id = l.purchase_order_id
        WHERE o.status = 'ORDERED' AND l.received_quantity < l.quantity AND l.due_date < ${today}::date
        GROUP BY o.supplier_id
      )
      SELECT s.id, s.code, s.name, s.name_kana, s.category, COUNT(v.supplier_id)::int AS lines,
        COUNT(*) FILTER (WHERE v.receipt_date <= v.due_date)::int AS on_time,
        AVG(v.receipt_date - v.due_date) FILTER (WHERE v.receipt_date > v.due_date) AS late_days,
        AVG(v.receipt_date - v.order_date) AS lead_days,
        SUM(v.delivered_quantity * v.unit_price) AS delivered,
        SUM(v.defects * v.unit_price) AS defective,
        COUNT(*) FILTER (WHERE v.defects > 0)::int AS defect_lines,
        COALESCE(SUM(v.amount), 0) - COALESCE((SELECT SUM(t.amount) FROM purchase_returns t
          WHERE t.supplier_id = s.id AND t.cancelled_at IS NULL
            AND t.return_date BETWEEN ${from}::date AND ${to}::date), 0) AS amount,
        COALESCE(MAX(d.lines), 0) AS overdue
      FROM suppliers s
      LEFT JOIN received v ON v.supplier_id = s.id
      LEFT JOIN overdue d ON d.supplier_id = s.id
      WHERE (v.supplier_id IS NOT NULL OR d.supplier_id IS NOT NULL)
        AND (${supplierId}::uuid IS NULL OR s.id = ${supplierId}::uuid)
      GROUP BY s.id ORDER BY s.code`,
  ]);
  const days = (value: Numeric) => (value ? toDecimal(value).toDecimalPlaces(1) : null);
  return rows.map((row) => {
    const rates = {
      onTimeRate: percentOf(row.on_time, row.lines),
      defectRate: percentOf(row.defective ?? 0, row.delivered ?? 0),
    };
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      nameKana: row.name_kana,
      category: row.category,
      lines: row.lines,
      onTime: row.on_time,
      ...rates,
      defectLines: row.defect_lines,
      /** 遅れて届いた明細の、平均の遅れ */
      lateDays: days(row.late_days),
      /** 発注から入荷までの、平均の日数 */
      averageDays: days(row.lead_days),
      amount: toDecimal(row.amount ?? 0),
      delivered: toDecimal(row.delivered ?? 0),
      defective: toDecimal(row.defective ?? 0),
      /** 納期を過ぎても届いていない明細 */
      overdue: row.overdue,
      rating: rateSupplier(rates, setting),
    };
  });
}

export type SupplierPerformance = Awaited<ReturnType<typeof evaluateSuppliers>>[number];

/** 計算して求める値なので、絞り込みと並べ替えは取得後に行う */
export async function listSupplierPerformance(params: Omit<SupplierPerformanceListParams, "page" | "size">) {
  const { q, months, category, rating, sort, dir } = params;
  const sign = dir === "asc" ? 1 : -1;
  const compare = (a: SupplierPerformance, b: SupplierPerformance) =>
    sort === "code"
      ? 0
      : sort === "lines"
        ? a.lines - b.lines
        : toDecimal(a[sort] ?? 0).comparedTo(toDecimal(b[sort] ?? 0));
  return (await evaluateSuppliers(evaluationStart(months)))
    .filter((row) => matchesText(q, row.code, row.name) || row.nameKana.includes(toKatakana(q)))
    .filter((row) => category === "ALL" || row.category === category)
    .filter((row) => rating === "ALL" || row.rating === rating)
    .toSorted((a, b) => sign * (compare(a, b) || (sort === "code" ? (a.code < b.code ? -1 : 1) : 0)));
}
