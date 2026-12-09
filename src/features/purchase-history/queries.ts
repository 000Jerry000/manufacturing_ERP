import "server-only";
import type { PurchaseHistoryListParams } from "@/features/purchase-history/schema";
import { Prisma } from "@/generated/prisma/client";
import type { PurchaseOrderType } from "@/generated/prisma/enums";
import { toIsoDate } from "@/lib/format";
import { type Decimal, toDecimal } from "@/lib/money";
import { db } from "@/server/db";

/**
 * 購買履歴。入荷と、仕入先への返品(数量と金額は負の数)を、明細ごとに並べる。
 * 金額を足すと、経営分析の仕入高と一致する。
 * 呼び出し側で purchaseOrders.view を確認してから使うこと。単価と金額の表示には canViewMaterialCost も必要。
 */

type Numeric = Prisma.Decimal | null;

type HistoryRow = {
  id: string;
  kind: "RECEIPT" | "RETURN";
  document_id: string;
  document_number: string;
  date: Date;
  supplier_id: string;
  supplier_name: string;
  order_id: string;
  order_number: string;
  order_type: PurchaseOrderType;
  item_id: string | null;
  item_code: string | null;
  category: string | null;
  name: string;
  specification: string;
  unit: string;
  due_date: Date;
  rejected: Prisma.Decimal;
  quantity: Prisma.Decimal;
  unit_price: Prisma.Decimal;
  previous_price: Numeric;
  amount: Prisma.Decimal;
};

/** 前回の単価は絞り込む前の履歴から求めるため、条件は外側の WHERE で付ける */
const HISTORY = Prisma.sql`
  FROM (
    SELECT rl.id, 'RECEIPT' AS kind, r.id AS document_id, r.number AS document_number, r.receipt_date AS date,
      r.supplier_id, rl.purchase_order_line_id, rl.rejected_quantity AS rejected, rl.accepted_quantity AS quantity,
      rl.unit_price, rl.amount,
      LAG(rl.unit_price) OVER (PARTITION BY ol.item_id ORDER BY r.receipt_date, rl.id) AS previous_price
    FROM goods_receipt_lines rl
    JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
    JOIN purchase_order_lines ol ON ol.id = rl.purchase_order_line_id
    UNION ALL
    SELECT tl.id, 'RETURN', t.id, t.number, t.return_date, t.supplier_id, rl.purchase_order_line_id, 0, -tl.quantity,
      tl.unit_price, -tl.amount, NULL
    FROM purchase_return_lines tl
    JOIN purchase_returns t ON t.id = tl.purchase_return_id AND t.cancelled_at IS NULL
    JOIN goods_receipt_lines rl ON rl.id = tl.goods_receipt_line_id
  ) e
  JOIN purchase_order_lines l ON l.id = e.purchase_order_line_id
  JOIN purchase_orders o ON o.id = l.purchase_order_id
  JOIN suppliers s ON s.id = e.supplier_id
  LEFT JOIN items i ON i.id = l.item_id
  LEFT JOIN materials m ON m.item_id = i.id
  LEFT JOIN material_categories c ON c.id = m.category_id`;

const SELECT_ENTRIES = Prisma.sql`
  SELECT e.id, e.kind, e.document_id, e.document_number, e.date, e.supplier_id, s.name AS supplier_name,
    o.id AS order_id, o.number AS order_number, o.type AS order_type, l.item_id, i.code AS item_code,
    c.name AS category, l.name, l.specification, l.unit, l.due_date, e.rejected, e.quantity, e.unit_price,
    e.previous_price, e.amount
  ${HISTORY}`;

const escapeLike = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

function whereOf(params: PurchaseHistoryListParams) {
  const { q, supplier, kind, type, category, from, to } = params;
  const [text, halfWidth] = [escapeLike(q), escapeLike(q.normalize("NFKC"))];
  const conditions = [
    q &&
      Prisma.sql`(e.document_number ILIKE ${halfWidth} OR o.number ILIKE ${halfWidth} OR i.code ILIKE ${halfWidth}
        OR l.name ILIKE ${text} OR l.specification ILIKE ${text} OR s.name ILIKE ${text})`,
    supplier !== "ALL" && Prisma.sql`e.supplier_id = ${supplier}::uuid`,
    kind !== "ALL" && Prisma.sql`e.kind = ${kind}`,
    type !== "ALL" && Prisma.sql`o.type::text = ${type}`,
    category !== "ALL" && Prisma.sql`c.code = ${category}`,
    from && Prisma.sql`e.date >= ${from}::date`,
    to && Prisma.sql`e.date <= ${to}::date`,
  ].filter((condition) => !!condition);
  return conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
}

const SORT_COLUMNS = {
  date: Prisma.sql`e.date`,
  item: Prisma.sql`i.code`,
  supplier: Prisma.sql`s.code`,
  unitPrice: Prisma.sql`e.unit_price`,
  amount: Prisma.sql`e.amount`,
};

const toEntry = (row: HistoryRow) => ({
  id: row.id,
  kind: row.kind,
  document: {
    number: row.document_number,
    href: `/goods-receipts/${row.kind === "RETURN" ? "returns/" : ""}${row.document_id}`,
  },
  date: row.date,
  supplier: { id: row.supplier_id, name: row.supplier_name },
  order: { id: row.order_id, number: row.order_number, type: row.order_type },
  item: row.item_id && row.item_code ? { id: row.item_id, code: row.item_code } : null,
  category: row.category ?? "",
  name: row.name,
  specification: row.specification,
  unit: row.unit,
  dueDate: row.due_date,
  /** 納期より遅れた日数。返品では null */
  daysLate:
    row.kind === "RETURN"
      ? null
      : Math.max(Math.round((Date.parse(toIsoDate(row.date)) - Date.parse(toIsoDate(row.due_date))) / 86_400_000), 0),
  rejected: toDecimal(row.rejected),
  quantity: toDecimal(row.quantity),
  unitPrice: toDecimal(row.unit_price),
  /** 同じ材料を、前回仕入れたときの単価 */
  previousPrice: row.item_id && row.previous_price ? toDecimal(row.previous_price) : null,
  amount: toDecimal(row.amount),
});

export type PurchaseEntry = ReturnType<typeof toEntry>;

async function loadEntries(params: PurchaseHistoryListParams, page: Prisma.Sql) {
  const direction = params.dir === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const rows = await db.$queryRaw<HistoryRow[]>`
    ${SELECT_ENTRIES} ${whereOf(params)}
    ORDER BY ${SORT_COLUMNS[params.sort]} ${direction} NULLS LAST, e.date DESC, e.document_number DESC, e.id
    ${page}`;
  return rows.map(toEntry);
}

export async function listPurchaseHistory(params: PurchaseHistoryListParams) {
  const [totals, rows] = await Promise.all([
    db.$queryRaw<{ count: number; amount: Numeric }[]>`
      SELECT COUNT(*)::int AS count, SUM(e.amount) AS amount ${HISTORY} ${whereOf(params)}`,
    loadEntries(params, Prisma.sql`LIMIT ${params.size} OFFSET ${(params.page - 1) * params.size}`),
  ]);
  return { total: totals[0]!.count, amount: toDecimal(totals[0]!.amount ?? 0) as Decimal, rows };
}

export const listPurchaseHistoryForExport = (params: PurchaseHistoryListParams) => loadEntries(params, Prisma.empty);

/** 材料の詳細画面に出す、最近の仕入 */
export async function listRecentPurchases(itemId: string, limit = 10) {
  const rows = await db.$queryRaw<HistoryRow[]>`
    ${SELECT_ENTRIES} WHERE l.item_id = ${itemId}::uuid ORDER BY e.date DESC, e.document_number DESC LIMIT ${limit}`;
  return rows.map(toEntry);
}
