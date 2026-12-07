import "server-only";
import { fitsUnit } from "@/features/items/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { StockMovementType } from "@/generated/prisma/enums";
import { formatDecimal, fromIsoDate } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";
import { BusinessError, type ServiceContext } from "@/server/context";

/**
 * 在庫の入出庫。在庫数を変える処理は、必ずここを通す。
 * 台帳(stock_movements)への追記と、残高・評価単価の更新を 1 つのトランザクションで行う。
 */

export type NewMovement = {
  type: StockMovementType;
  itemId: string;
  warehouseId: string;
  /** 業務上の日付(YYYY-MM-DD) */
  movedOn: string;
  /** 入庫は正、出庫は負 */
  quantity: DecimalInput;
  /** 入庫の単価。省略すると現在の評価単価を使う。出庫は常に評価単価で評価する */
  unitCost?: DecimalInput;
  reason?: string;
  goodsReceiptLineId?: string;
  productionOrderId?: string;
  inspectionId?: string;
  shipmentLineId?: string;
  saleLineId?: string;
  stocktakeLineId?: string;
  reversesId?: string;
};

type StockRow = { item_id: string; quantity: Prisma.Decimal; average_cost: Prisma.Decimal };

/** 同じ品目の入出庫を直列化する。デッドロックを避けるため、必ず ID の順にロックする */
async function lockStocks(tx: Prisma.TransactionClient, itemIds: string[]) {
  const ids = [...new Set(itemIds)].toSorted();
  await tx.itemStock.createMany({ data: ids.map((itemId) => ({ itemId })), skipDuplicates: true });
  const rows = await tx.$queryRaw<StockRow[]>`
    SELECT item_id, quantity, average_cost FROM item_stocks
    WHERE item_id = ANY(${ids}::uuid[]) ORDER BY item_id FOR UPDATE`;
  return new Map(
    rows.map((row) => [
      row.item_id,
      { quantity: toDecimal(row.quantity), averageCost: toDecimal(row.average_cost) },
    ]),
  );
}

/** 入庫後の移動平均単価。在庫がなくなるときは、直前の単価を残す */
export function nextAverageCost(
  current: { quantity: Decimal; averageCost: Decimal },
  quantity: Decimal,
  unitCost: Decimal,
): Decimal {
  const total = current.quantity.add(quantity);
  if (total.lte(0)) return current.averageCost;
  const value = current.quantity.mul(current.averageCost).add(quantity.mul(unitCost));
  // 入荷の取消で金額が足りなくなる場合は、単価を変えない
  if (value.isNegative()) return current.averageCost;
  return value.div(total).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

export async function postMovements(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  movements: NewMovement[],
) {
  if (movements.length === 0) return;
  const stocks = await lockStocks(
    tx,
    movements.map((movement) => movement.itemId),
  );
  const items = await tx.item.findMany({ where: { id: { in: [...stocks.keys()] } } });

  for (const movement of movements) {
    const stock = stocks.get(movement.itemId)!;
    const item = items.find((row) => row.id === movement.itemId)!;
    const quantity = toDecimal(movement.quantity);
    if (!fitsUnit(quantity, item.unit)) {
      throw new BusinessError(`「${item.code} ${item.name}」の数量は、${item.unit}単位の整数で入力してください。`);
    }
    const key = { itemId: movement.itemId, warehouseId: movement.warehouseId };
    const balance = await tx.stockBalance.findUnique({ where: { itemId_warehouseId: key } });
    const before = toDecimal(balance?.quantity ?? 0);
    const after = before.add(quantity);
    if (after.isNegative()) {
      throw new BusinessError(
        `在庫が不足しています。${item.code} ${item.name}: 在庫 ${formatDecimal(before)}${item.unit}、必要 ${formatDecimal(quantity.abs())}${item.unit}`,
      );
    }

    const isInbound = quantity.isPositive();
    const currentCost = stock.averageCost.isZero() ? toDecimal(item.standardCost) : stock.averageCost;
    const changesCost = movement.unitCost !== undefined && (isInbound || movement.reversesId);
    const unitCost = changesCost ? toDecimal(movement.unitCost!) : currentCost;
    stock.averageCost = nextAverageCost({ ...stock, averageCost: currentCost }, quantity, unitCost);
    stock.quantity = stock.quantity.add(quantity);

    await tx.stockBalance.upsert({
      where: { itemId_warehouseId: key },
      create: { ...key, quantity: after.toString() },
      update: { quantity: after.toString() },
    });
    await tx.stockMovement.create({
      data: {
        ...movement,
        movedOn: fromIsoDate(movement.movedOn),
        quantity: quantity.toString(),
        unitCost: unitCost.toString(),
        amount: quantity.mul(unitCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString(),
        balanceAfter: after.toString(),
        reason: movement.reason?.slice(0, 200) ?? "",
        createdById: context.actor?.id ?? null,
        createdAt: context.now,
      },
    });
  }

  for (const [itemId, stock] of stocks) {
    await tx.itemStock.update({
      where: { itemId },
      data: { quantity: stock.quantity.toString(), averageCost: stock.averageCost.toString() },
    });
  }
}

/** 記録した入出庫を、同じ単価の反対の行で取り消す */
export async function reverseMovements(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  where: Prisma.StockMovementWhereInput,
  options: { movedOn: string; reason: string },
) {
  const rows = await tx.stockMovement.findMany({
    where: { ...where, reversesId: null, reversedBy: null },
    orderBy: { id: "desc" },
  });
  await postMovements(
    tx,
    context,
    rows.map((row) => ({
      type: row.type,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      movedOn: options.movedOn,
      quantity: row.quantity.neg(),
      unitCost: row.unitCost,
      reason: options.reason,
      goodsReceiptLineId: row.goodsReceiptLineId ?? undefined,
      productionOrderId: row.productionOrderId ?? undefined,
      inspectionId: row.inspectionId ?? undefined,
      shipmentLineId: row.shipmentLineId ?? undefined,
      saleLineId: row.saleLineId ?? undefined,
      reversesId: row.id,
    })),
  );
}

/** 品目の種類に応じた、入出庫先の初期値 */
export async function defaultWarehouse(tx: Prisma.TransactionClient, itemType: "PRODUCT" | "MATERIAL") {
  const row =
    (await tx.warehouse.findUnique({ where: { defaultItemType: itemType, isActive: true } })) ??
    (await tx.warehouse.findFirst({ where: { isActive: true }, orderBy: { code: "asc" } }));
  if (!row) throw new BusinessError("使用できる倉庫がありません。倉庫を登録してください。");
  return row;
}
