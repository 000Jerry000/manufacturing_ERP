import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { type Decimal, toDecimal } from "@/lib/money";
import type { DbClient } from "@/server/db";

export type Reservation = {
  itemId: string;
  /** 製品を待っている受注 */
  id: string;
  number: string;
  createdById: string | null;
  quantity: Decimal;
};

/**
 * 受注生産で完成し、出荷を待っている数を、受注ごとに求める。計算のしかたは、在庫の見通し(positions.ts)の引当と同じ。
 * 在庫から出荷する受注は、早い者勝ちなので含めない。
 */
export async function listReservations(
  client: DbClient,
  itemIds: string[],
  { exceptOrderId }: { exceptOrderId?: string } = {},
): Promise<Reservation[]> {
  const rows = await client.$queryRaw<
    { item_id: string; id: string; number: string; created_by_id: string | null; quantity: Prisma.Decimal }[]
  >`
    SELECT l.item_id, o.id, o.number, o.created_by_id,
      SUM(LEAST(GREATEST(p.completed - l.shipped_quantity, 0), l.quantity - l.shipped_quantity)) AS quantity
    FROM sales_order_lines l
    JOIN sales_orders o ON o.id = l.sales_order_id AND o.status = 'CONFIRMED' AND o.links_inventory
      AND o.id IS DISTINCT FROM ${exceptOrderId ?? null}::uuid
    JOIN (
      SELECT sales_order_line_id, SUM(completed_quantity) AS completed
      FROM production_orders GROUP BY sales_order_line_id
    ) p ON p.sales_order_line_id = l.id
    WHERE l.item_id = ANY(${itemIds}::uuid[]) AND NOT l.from_stock
      AND l.shipped_quantity < l.quantity AND p.completed > l.shipped_quantity
    GROUP BY l.item_id, o.id
    ORDER BY o.number`;
  return rows.map((row) => ({
    itemId: row.item_id,
    id: row.id,
    number: row.number,
    createdById: row.created_by_id,
    quantity: toDecimal(row.quantity),
  }));
}
