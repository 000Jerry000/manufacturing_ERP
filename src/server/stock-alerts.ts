import "server-only";
import { notify } from "@/features/notifications/service";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal } from "@/lib/format";
import { Decimal, toDecimal } from "@/lib/money";
import { usersWithPermission } from "@/server/approvals";
import { type ServiceContext, nowOf } from "@/server/context";

type StockItem = { id: string; type: string; code: string; name: string; unit: string; safetyStock: Prisma.Decimal };

/**
 * 入出庫で、在庫(全倉庫の合計)が下限を下回った品目を、補充を手配する人に知らせる。
 * 下限は、材料は発注点と安全在庫の大きいほう、製品は安全在庫。下限が 0 の品目は知らせない。
 * 入出庫と同じトランザクションで送るため、入出庫を取り消せば通知も残らない。同じ品目は 1 日 1 回まで。
 */
export async function alertLowStock(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  items: StockItem[],
  quantities: Map<string, { before: Decimal; after: Decimal }>,
) {
  const decreased = items.filter((item) => {
    const change = quantities.get(item.id);
    return change !== undefined && change.after.lt(change.before);
  });
  if (decreased.length === 0) return;
  const materials = await tx.material.findMany({
    where: { itemId: { in: decreased.map((item) => item.id) } },
    select: { itemId: true, reorderPoint: true },
  });

  const today = businessToday(nowOf(context));
  const recipients = new Map<string, string[]>();
  for (const item of decreased) {
    const { before, after } = quantities.get(item.id)!;
    const reorderPoint = materials.find((row) => row.itemId === item.id)?.reorderPoint;
    const safetyStock = toDecimal(item.safetyStock);
    const limit = reorderPoint ? Decimal.max(toDecimal(reorderPoint), safetyStock) : safetyStock;
    if (!limit.isPositive() || after.gte(limit) || before.lt(limit)) continue;

    const isMaterial = item.type === "MATERIAL";
    const permission = isMaterial ? "purchaseOrders.edit" : "productionOrders.edit";
    if (!recipients.has(permission)) recipients.set(permission, await usersWithPermission(tx, permission));
    const label = isMaterial && reorderPoint && toDecimal(reorderPoint).gte(safetyStock) ? "発注点" : "安全在庫";
    await notify(tx, context, recipients.get(permission)!, {
      category: "ALERT",
      title: `${item.name} の在庫が${label}を下回りました`.slice(0, 100),
      body: `${item.code} ${item.name}: 在庫 ${formatDecimal(after)}${item.unit}(${label} ${formatDecimal(limit)}${item.unit})。${isMaterial ? "発注" : "製造"}の手配を確認してください。`,
      href: `/inventory/${item.id}`,
      dedupeKey: `low-stock:${item.id}:${today}`,
    });
  }
}
