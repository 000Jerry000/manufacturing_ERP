import "server-only";
import { getPositions } from "@/features/inventory/positions";
import type { AvailabilityStatus } from "@/features/production/schema";
import type { Prisma } from "@/generated/prisma/client";
import { toIsoDate } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 発注残と、半製品の製造の、予定日と数量。予定日の早い順 */
async function listIncoming(tx: Prisma.TransactionClient, itemIds: string[]) {
  return tx.$queryRaw<{ item_id: string; due: Date; quantity: Prisma.Decimal }[]>`
    SELECT l.item_id, l.due_date AS due, l.quantity - l.received_quantity AS quantity
    FROM purchase_order_lines l
    JOIN purchase_orders o ON o.id = l.purchase_order_id AND o.status IN ('DRAFT', 'PENDING', 'ORDERED')
    WHERE l.item_id = ANY(${itemIds}::uuid[]) AND l.quantity > l.received_quantity
    UNION ALL
    SELECT item_id, due_date, quantity FROM production_orders
    WHERE item_id = ANY(${itemIds}::uuid[]) AND sales_order_line_id IS NULL
      AND status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS', 'INSPECTION')
    ORDER BY due`;
}

type Requirement = { itemId: string; requiredQuantity: DecimalInput };

/**
 * 部材がそろうかどうかを確かめる。ほかの計画と製造指示で使う分は、先に引いておく。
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
    let covered = position.onHand.sub(reserved);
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
      incoming: position.onOrder.add(position.inProduction).toString(),
      shortage: shortage.toString(),
      /** 足りるようになる入荷の予定日。在庫で足りるときと、足りないときは null */
      arrival: shortage.gt(0) ? null : arrival,
      status,
    };
  });
}

export type MaterialAvailability = Awaited<ReturnType<typeof checkMaterials>>[number];
