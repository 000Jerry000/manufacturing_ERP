import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { BusinessError } from "@/server/context";

/**
 * 単位を変えると、在庫の残高や、見積・受注・発注・部品構成の数量の意味が変わってしまう。
 * どの記録にもまだ使っていない品目だけ、単位を変えられる。
 */
export async function assertUnitChangeable(
  tx: Prisma.TransactionClient,
  itemId: string,
  change: { before: string; after: string },
) {
  if (change.before === change.after) return;
  const { _count: used } = await tx.item.findUniqueOrThrow({
    where: { id: itemId },
    select: {
      _count: {
        select: {
          stockMovements: true,
          usedIn: true,
          quotationLines: true,
          salesOrderLines: true,
          productionOrders: true,
          productionOrderMaterials: true,
          purchaseRequestLines: true,
          purchaseOrderLines: true,
        },
      },
    },
  });
  if (Object.values(used).every((count) => count === 0)) return;
  const message = `入出庫や伝票、部品構成で使っているため、単位(${change.before})を変更できません。単位を変える場合は、新しい品目を登録してください。`;
  throw new BusinessError(message, { unit: message });
}
