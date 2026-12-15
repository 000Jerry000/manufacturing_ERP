import "server-only";
import { getPositions } from "@/features/inventory/positions";
import type { AvailabilityStatus } from "@/features/production/schema";
import type { Prisma } from "@/generated/prisma/client";
import { toIsoDate } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 発注残、まだ発注していない購買依頼、半製品の製造の、予定日と数量。予定日の早い順 */
async function listIncoming(tx: Prisma.TransactionClient, itemIds: string[]) {
  return tx.$queryRaw<{ item_id: string; due: Date; quantity: Prisma.Decimal }[]>`
    SELECT l.item_id, l.due_date AS due, l.quantity - l.received_quantity AS quantity
    FROM purchase_order_lines l
    JOIN purchase_orders o ON o.id = l.purchase_order_id AND o.status IN ('DRAFT', 'PENDING', 'ORDERED')
    LEFT JOIN production_orders po ON po.id = o.production_order_id
    WHERE l.item_id = ANY(${itemIds}::uuid[]) AND l.quantity > l.received_quantity
      AND COALESCE(po.links_inventory, true)
    UNION ALL
    SELECT l.item_id, l.desired_date, l.quantity
    FROM purchase_request_lines l
    JOIN purchase_requests r ON r.id = l.purchase_request_id AND r.status IN ('DRAFT', 'PENDING', 'APPROVED')
    WHERE l.item_id = ANY(${itemIds}::uuid[]) AND NOT EXISTS (
      SELECT 1 FROM purchase_order_lines p JOIN purchase_orders o ON o.id = p.purchase_order_id
      WHERE p.request_line_id = l.id AND o.status <> 'CANCELLED'
    )
    UNION ALL
    SELECT item_id, due_date, quantity FROM production_orders
    WHERE item_id = ANY(${itemIds}::uuid[]) AND sales_order_line_id IS NULL
      AND status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS', 'INSPECTION')
    ORDER BY due`;
}

type Requirement = { itemId: string; requiredQuantity: DecimalInput };

/** 指示書の部材のうち、これから出庫する数 */
export const remainingMaterials = (
  materials: { itemId: string; requiredQuantity: DecimalInput; issuedQuantity: DecimalInput }[],
): Requirement[] =>
  materials.map((line) => ({
    itemId: line.itemId,
    requiredQuantity: Decimal.max(toDecimal(line.requiredQuantity).sub(toDecimal(line.issuedQuantity)), 0),
  }));

/**
 * 部材がそろうかどうかを確かめる。ほかの計画と指示書で使う分は、先に引いておく。
 * 登録済みの計画を確かめるときは、その計画で使う分を own に渡して、二重に引かないようにする。
 */
export async function checkMaterials(
  tx: Prisma.TransactionClient,
  requirements: Requirement[],
  { startDate, own = [] }: { startDate: string; own?: Requirement[] },
) {
  const itemIds = requirements.map((row) => row.itemId);
  if (itemIds.length === 0) return [];
  const positions = await getPositions(tx, { itemIds });
  const incoming = await listIncoming(tx, itemIds);
  return requirements.map(({ itemId, requiredQuantity }) => {
    const position = positions.find((row) => row.itemId === itemId)!;
    const required = toDecimal(requiredQuantity);
    const ownQuantity = toDecimal(own.find((row) => row.itemId === itemId)?.requiredQuantity ?? 0);
    const reserved = position.allocated.add(position.planned).sub(ownQuantity);
    // 出庫が終わった部材は、ほかの指示書で在庫が足りなくても、この製造には影響しない
    let covered = required.isZero() ? required : position.onHand.sub(reserved);
    let arrival: string | null = null;
    for (const row of incoming.filter((line) => line.item_id === itemId)) {
      if (covered.gte(required)) break;
      covered = covered.add(toDecimal(row.quantity));
      arrival = toIsoDate(row.due);
    }
    const shortage = Decimal.max(required.sub(covered), 0);
    const status: AvailabilityStatus = shortage.gt(0)
      ? "SHORT"
      : !arrival
        ? "STOCK"
        : arrival <= startDate
          ? "INCOMING"
          : "LATE";
    return {
      itemId,
      code: position.code,
      name: position.name,
      unit: position.unit,
      required: required.toString(),
      onHand: position.onHand.toString(),
      reserved: reserved.toString(),
      incoming: position.onOrder.add(position.requested).add(position.inProduction).toString(),
      shortage: shortage.toString(),
      /** 足りるようになる入荷の予定日。在庫で足りるときと、足りないときは null */
      arrival: shortage.gt(0) ? null : arrival,
      status,
    };
  });
}

export type MaterialAvailability = Awaited<ReturnType<typeof checkMaterials>>[number];
