import "server-only";
import { getSuggestions } from "@/features/replenishment/queries";
import type { ReorderLine } from "@/features/replenishment/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/format";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { lockItemsForReorder } from "@/server/locks";

/**
 * 提案の画面で選んだ材料を、手配する直前に計算し直す。
 * 画面を開いたあとに、ほかの利用者が手配した材料は、二重に手配しないように断る。
 */
export async function claimSuggestions(tx: Prisma.TransactionClient, context: ServiceContext, reorder: ReorderLine[]) {
  const itemIds = reorder.map((line) => line.itemId);
  if (new Set(itemIds).size < itemIds.length) throw new BusinessError("同じ材料を 2 回選んでいます。画面を再読み込みしてください。");
  await lockItemsForReorder(tx, itemIds);
  const today = businessToday(nowOf(context));
  const suggestions = await getSuggestions(tx, { today, itemIds });
  const materials = await tx.material.findMany({
    where: { itemId: { in: itemIds } },
    include: { item: true, defaultSupplier: true },
  });
  const settled = materials.filter((row) => !suggestions.some(({ position }) => position.itemId === row.itemId));
  if (settled.length > 0) {
    const names = settled.map((row) => row.item.name).join("、");
    throw new BusinessError(
      `「${names}」は、既に手配されているか、在庫が足りています。画面を再読み込みして、手配の提案を確かめてください。`,
    );
  }
  const lines = reorder.map(({ itemId, quantity }) => {
    const material = materials.find((row) => row.itemId === itemId);
    if (!material) throw new BusinessError("選択した材料が見つかりません。画面を再読み込みしてください。");
    return { material, quantity, suggestion: suggestions.find(({ position }) => position.itemId === itemId)! };
  });
  return { today, lines };
}
