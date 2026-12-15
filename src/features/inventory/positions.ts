import "server-only";
import type { ItemType } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { Decimal, toDecimal } from "@/lib/money";

/** 在庫に入れる発注。在庫と連動しない指示書のための発注は、入荷しても在庫にしない */
export const STOCKED_PURCHASE = {
  OR: [{ productionOrderId: null }, { productionOrder: { linksInventory: true } }],
} satisfies Prisma.PurchaseOrderWhereInput;

/**
 * 品目ごとの在庫の見通し。
 *
 * - 引当: 手持ちの在庫のうち、使い道が決まっている数
 *   - 指示書の部材で、まだ出庫していない数(検査待ちで、完成のときに使う分を含む)
 *   - 在庫から出荷する受注の未出荷数
 *   - 受注生産で完成し、出荷を待っている数
 * - 計画中の所要: まだ指示していない生産計画で使う数
 * - 発注残: 発注して(承認待ちを含む)、まだ入荷していない数
 * - 依頼中: 購買依頼のうち、まだ発注していない数
 * - 製造中: 受注に結び付かない生産(半製品や在庫補充)で、完成を待っている数
 *
 * 在庫と連動しない受注と、その指示書、指示書のための発注は、どれにも含めない。
 */
type PositionRow = {
  id: string;
  type: ItemType;
  code: string;
  name: string;
  unit: string;
  safety_stock: Prisma.Decimal;
  lead_time_days: number;
  standard_cost: Prisma.Decimal;
  on_hand: Prisma.Decimal;
  average_cost: Prisma.Decimal;
  allocated: Prisma.Decimal;
  planned: Prisma.Decimal;
  on_order: Prisma.Decimal;
  requested: Prisma.Decimal;
  reorder_point: Prisma.Decimal;
  in_production: Prisma.Decimal;
  need_date: Date | null;
};

export type ItemPosition = {
  itemId: string;
  type: ItemType;
  code: string;
  name: string;
  unit: string;
  leadTimeDays: number;
  safetyStock: Decimal;
  /** 発注点。製品では 0 */
  reorderPoint: Decimal;
  onHand: Decimal;
  /** 評価単価。在庫を持ったことがなければ標準単価 */
  unitCost: Decimal;
  allocated: Decimal;
  planned: Decimal;
  onOrder: Decimal;
  requested: Decimal;
  inProduction: Decimal;
  /** いま自由に使える数(手持ち - 引当) */
  available: Decimal;
  /** 予定をすべて反映したあとの数 */
  projected: Decimal;
  /** 安全在庫を保つために、追加で手配が必要な数 */
  shortage: Decimal;
  /** 見込みが発注点を下回り、手配を始める時期になっている */
  needsReorder: boolean;
  /** 未出庫の部材を最初に使う日 */
  needDate: Date | null;
};

export async function getPositions(
  tx: Prisma.TransactionClient,
  filter: { itemIds?: string[]; type?: ItemType } = {},
): Promise<ItemPosition[]> {
  const ids = filter.itemIds ?? null;
  const type = filter.type ?? null;
  const rows = await tx.$queryRaw<PositionRow[]>`
    WITH components AS (
      SELECT m.item_id,
        SUM(GREATEST(m.required_quantity - m.issued_quantity, 0)) FILTER (WHERE o.status <> 'PLANNED') AS allocated,
        SUM(m.required_quantity) FILTER (WHERE o.status = 'PLANNED') AS planned,
        MIN(o.planned_start) FILTER (WHERE m.required_quantity > m.issued_quantity) AS need_date
      FROM production_order_materials m
      JOIN production_orders o ON o.id = m.production_order_id
      WHERE o.links_inventory AND o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS', 'INSPECTION')
      GROUP BY m.item_id
    ),
    sales AS (
      SELECT l.item_id,
        SUM(CASE
          WHEN l.from_stock THEN l.quantity - l.shipped_quantity
          WHEN NOT s.links_inventory THEN 0
          ELSE LEAST(GREATEST(COALESCE(p.completed, 0) - l.shipped_quantity, 0), l.quantity - l.shipped_quantity)
        END) AS allocated
      FROM sales_order_lines l
      JOIN sales_orders s ON s.id = l.sales_order_id AND s.status = 'CONFIRMED'
      LEFT JOIN (
        SELECT sales_order_line_id, SUM(completed_quantity) AS completed
        FROM production_orders WHERE sales_order_line_id IS NOT NULL GROUP BY sales_order_line_id
      ) p ON p.sales_order_line_id = l.id
      GROUP BY l.item_id
    ),
    purchases AS (
      SELECT l.item_id, SUM(l.quantity - l.received_quantity) AS on_order
      FROM purchase_order_lines l
      JOIN purchase_orders o ON o.id = l.purchase_order_id AND o.status IN ('DRAFT', 'PENDING', 'ORDERED')
      LEFT JOIN production_orders po ON po.id = o.production_order_id
      WHERE l.item_id IS NOT NULL AND COALESCE(po.links_inventory, true)
      GROUP BY l.item_id
    ),
    requests AS (
      SELECT l.item_id, SUM(l.quantity) AS requested
      FROM purchase_request_lines l
      JOIN purchase_requests r ON r.id = l.purchase_request_id AND r.status IN ('DRAFT', 'PENDING', 'APPROVED')
      WHERE l.item_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM purchase_order_lines p JOIN purchase_orders o ON o.id = p.purchase_order_id
        WHERE p.request_line_id = l.id AND o.status <> 'CANCELLED'
      )
      GROUP BY l.item_id
    ),
    production AS (
      SELECT item_id, SUM(quantity) AS in_production
      FROM production_orders
      WHERE sales_order_line_id IS NULL AND status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS', 'INSPECTION')
      GROUP BY item_id
    )
    SELECT i.id, i.type, i.code, i.name, i.unit, i.safety_stock, i.lead_time_days, i.standard_cost,
      COALESCE(s.quantity, 0) AS on_hand,
      COALESCE(s.average_cost, 0) AS average_cost,
      COALESCE(c.allocated, 0) + COALESCE(sales.allocated, 0) AS allocated,
      COALESCE(c.planned, 0) AS planned,
      COALESCE(p.on_order, 0) AS on_order,
      COALESCE(r.requested, 0) AS requested,
      COALESCE(mt.reorder_point, 0) AS reorder_point,
      COALESCE(m.in_production, 0) AS in_production,
      c.need_date
    FROM items i
    LEFT JOIN item_stocks s ON s.item_id = i.id
    LEFT JOIN components c ON c.item_id = i.id
    LEFT JOIN sales ON sales.item_id = i.id
    LEFT JOIN materials mt ON mt.item_id = i.id
    LEFT JOIN purchases p ON p.item_id = i.id
    LEFT JOIN requests r ON r.item_id = i.id
    LEFT JOIN production m ON m.item_id = i.id
    WHERE (${ids}::uuid[] IS NULL OR i.id = ANY(${ids}::uuid[]))
      AND (${type}::text IS NULL OR i.type::text = ${type}::text)
      AND (i.is_active OR COALESCE(s.quantity, 0) > 0 OR ${ids}::uuid[] IS NOT NULL)
    ORDER BY i.type DESC, i.code`;

  return rows.map((row) => {
    const averageCost = toDecimal(row.average_cost);
    const onHand = toDecimal(row.on_hand);
    const allocated = toDecimal(row.allocated);
    const planned = toDecimal(row.planned);
    const onOrder = toDecimal(row.on_order);
    const requested = toDecimal(row.requested);
    const reorderPoint = toDecimal(row.reorder_point);
    const inProduction = toDecimal(row.in_production);
    const safetyStock = toDecimal(row.safety_stock);
    const available = onHand.sub(allocated);
    const projected = available.sub(planned).add(onOrder).add(requested).add(inProduction);
    return {
      itemId: row.id,
      type: row.type,
      code: row.code,
      name: row.name,
      unit: row.unit,
      leadTimeDays: row.lead_time_days,
      safetyStock,
      reorderPoint,
      onHand,
      unitCost: averageCost.isZero() ? toDecimal(row.standard_cost) : averageCost,
      allocated,
      planned,
      onOrder,
      requested,
      inProduction,
      available,
      projected,
      shortage: Decimal.max(safetyStock.sub(projected), 0),
      needsReorder: projected.lt(Decimal.max(reorderPoint, safetyStock)),
      needDate: row.need_date,
    };
  });
}
