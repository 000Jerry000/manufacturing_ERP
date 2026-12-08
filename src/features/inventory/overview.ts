import "server-only";
import { listExpectedLines } from "@/features/goods-receipts/queries";
import { expectedReceiptListSchema } from "@/features/goods-receipts/schema";
import { type ItemPosition, getPositions } from "@/features/inventory/positions";
import { listMovements } from "@/features/inventory/queries";
import { movementListSchema } from "@/features/inventory/schema";
import { splitValue, valueOf } from "@/features/inventory/value";
import { canViewStockCost } from "@/features/items/access";
import type { ItemType } from "@/generated/prisma/enums";
import { type Decimal, sum } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { db } from "@/server/db";

/**
 * 在庫の概況。リンク先の一覧と件数・金額が一致するよう、一覧と同じ計算を使う。
 * 呼び出し側で inventory.view を確認してから使うこと。金額は、権限のある種類の品目だけを集計する。
 */

/** 表ごとの行数 */
const LIMIT = 8;

/** 使い始める日の早い順。日付のない品目は後ろに置く */
const byNeedDate = (a: ItemPosition, b: ItemPosition) =>
  (a.needDate?.getTime() ?? Infinity) - (b.needDate?.getTime() ?? Infinity) || (a.code < b.code ? -1 : 1);

const pickOf = (rows: ItemPosition[]) => ({ count: rows.length, rows: rows.slice(0, LIMIT) });

type ValueBar = { key: string; label: string; value: Decimal };

const totalsOf = (entries: ValueBar[]): ValueBar[] =>
  [...Map.groupBy(entries, (entry) => entry.key).values()]
    .map((group) => ({ ...group[0]!, value: sum(group.map((entry) => entry.value)) }))
    .filter((entry) => entry.value.gt(0))
    .toSorted((a, b) => b.value.comparedTo(a.value));

/** 区分ごと、倉庫ごとの在庫金額。どちらも、合計すると在庫金額と一致する */
async function loadValues(positions: ItemPosition[]) {
  const stocked = positions.filter((row) => row.onHand.gt(0));
  const items = await db.item.findMany({
    where: { id: { in: stocked.map((row) => row.itemId) } },
    select: {
      id: true,
      material: { select: { category: { select: { code: true, name: true } } } },
      product: { select: { category: { select: { code: true, name: true } } } },
      stockBalances: {
        where: { quantity: { gt: 0 } },
        select: { quantity: true, warehouse: { select: { id: true, name: true } } },
        orderBy: { warehouse: { code: "asc" } },
      },
    },
  });
  const itemOf = new Map(items.map((item) => [item.id, item]));
  const totalOf = (type: ItemType) =>
    sum(stocked.filter((row) => row.type === type).map((row) => valueOf(row.onHand, row.unitCost)));
  return {
    material: totalOf("MATERIAL"),
    product: totalOf("PRODUCT"),
    categories: totalsOf(
      stocked.map((row) => {
        const { material, product } = itemOf.get(row.itemId)!;
        const category = (material ?? product)!.category;
        return { key: `${row.type} ${category.code}`, label: category.name, value: valueOf(row.onHand, row.unitCost) };
      }),
    ),
    warehouses: totalsOf(
      stocked.flatMap((row) => {
        const balances = itemOf.get(row.itemId)!.stockBalances;
        const values = splitValue(balances, row.unitCost);
        return balances.map(({ warehouse }, index) => ({
          key: warehouse.id,
          label: warehouse.name,
          value: values[index]!,
        }));
      }),
    ),
  };
}

export async function getStockOverview(permissions: ReadonlySet<Permission>) {
  const positions = await getPositions(db);
  const visible = positions.filter((row) => canViewStockCost(permissions, row.type));
  const canViewReceipts = permissions.has("goodsReceipts.view");
  const [values, movements, expected, late] = await Promise.all([
    visible.length > 0 ? loadValues(visible) : null,
    listMovements(movementListSchema.parse({})),
    canViewReceipts ? listExpectedLines(expectedReceiptListSchema.parse({})) : null,
    canViewReceipts ? listExpectedLines(expectedReceiptListSchema.parse({ due: "LATE" })) : null,
  ]);
  const materials = positions.filter((row) => row.type === "MATERIAL");
  const products = positions.filter((row) => row.type === "PRODUCT" && row.onHand.gt(0));
  const needsReorder = materials.filter((row) => row.needsReorder);
  return {
    values,
    stockedCount: positions.filter((row) => row.onHand.gt(0)).length,
    /** 見込みが安全在庫を下回る品目 */
    short: pickOf(positions.filter((row) => row.shortage.gt(0)).toSorted(byNeedDate)),
    needsReorderCount: needsReorder.length,
    /** 発注点を下回ったが、安全在庫はまだ保てる材料 */
    low: pickOf(needsReorder.filter((row) => row.shortage.isZero()).toSorted(byNeedDate)),
    /** 材料の引当は、すべて製造指示の部材による */
    reserved: pickOf(materials.filter((row) => row.allocated.gt(0)).toSorted(byNeedDate)),
    products: pickOf(
      products.toSorted((a, b) => valueOf(b.onHand, b.unitCost).comparedTo(valueOf(a.onHand, a.unitCost))),
    ),
    movements: movements.rows.slice(0, LIMIT),
    expected: expected && { total: expected.total, late: late!.total, rows: expected.rows.slice(0, LIMIT) },
  };
}
