import "server-only";
import { fitsUnit } from "@/features/items/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { StockMovementType } from "@/generated/prisma/enums";
import { takeInOrder } from "@/lib/allocate";
import { formatDecimal, fromIsoDate } from "@/lib/format";
import { Decimal, type DecimalInput, sum, toDecimal } from "@/lib/money";
import { BusinessError, type ServiceContext } from "@/server/context";
import { nextDocumentNumber } from "@/server/numbering";
import { assertOpenPeriod } from "@/server/closing";
import { alertLowStock } from "@/server/stock-alerts";

/**
 * 在庫の入出庫。在庫数を変える処理は、必ずここを通す。
 * 台帳(stock_movements)への追記と、残高・評価単価の更新を 1 つのトランザクションで行う。
 *
 * 製品と半製品はロットごとに管理する。1 件の出庫が複数のロットにまたがるときは、ロットごとに行を分けて記録する。
 */

export type NewMovement = {
  type: StockMovementType;
  itemId: string;
  warehouseId: string;
  /** 業務上の日付(YYYY-MM-DD) */
  movedOn: string;
  /** 入庫は正、出庫は負 */
  quantity: DecimalInput;
  /** 入庫の単価。省略すると現在の評価単価を使う。出庫は、仕入先への返品を除いて評価単価で評価する */
  unitCost?: DecimalInput;
  reason?: string;
  /** 製品のロット。省略すると、出庫では pickLots の順に引き当て、入庫では新しいロットを作る */
  lotId?: string;
  /** 出荷する受注の明細。この明細のために製造したロットから使う */
  salesOrderLineId?: string;
  /** 入庫で作るロットの内容。製造指示を指定すると、その製造指示のロットに入れる */
  newLot?: { producedOn?: string; productionOrderId?: string; notes?: string };
  goodsReceiptLineId?: string;
  purchaseReturnLineId?: string;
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

type LotPart = { lotId: string | null; quantity: Decimal };

/**
 * 出庫するロットを決める。次の順に使い、同じ順位の中では製造日の古いものから使う。
 *
 * 1. 出荷する受注の明細のために製造したロット
 * 2. 使い道の決まっていないロット
 * 3. 出荷を待っている、ほかの受注のために製造したロット
 */
async function pickLots(tx: Prisma.TransactionClient, movement: NewMovement, quantity: Decimal): Promise<LotPart[]> {
  const balances = await tx.lotBalance.findMany({
    where: { warehouseId: movement.warehouseId, quantity: { gt: 0 }, lot: { itemId: movement.itemId } },
    include: {
      lot: {
        include: {
          productionOrder: {
            select: {
              salesOrderLineId: true,
              salesOrderLine: {
                select: { quantity: true, shippedQuantity: true, salesOrder: { select: { status: true } } },
              },
            },
          },
        },
      },
    },
    orderBy: [{ lot: { producedOn: "asc" } }, { lot: { number: "asc" } }],
  });
  const rankOf = ({ lot: { productionOrder } }: (typeof balances)[number]) => {
    if (!productionOrder?.salesOrderLineId) return 1;
    if (productionOrder.salesOrderLineId === movement.salesOrderLineId) return 0;
    const line = productionOrder.salesOrderLine;
    // 出荷の終わった明細のために製造したものは、余った分なので、自由に使える
    return line?.salesOrder.status === "CONFIRMED" && line.shippedQuantity.lt(line.quantity) ? 2 : 1;
  };
  const { parts, rest } = takeInOrder(
    balances.toSorted((a, b) => rankOf(a) - rankOf(b)),
    quantity,
  );
  if (!rest.isZero()) throw new BusinessError("ロットの在庫が不足しています。画面を再読み込みしてください。");
  return parts.map((part) => ({ lotId: part.row.lotId, quantity: part.quantity.neg() }));
}

/** 入庫するロットを用意する。製造指示のロットは 1 つだけにし、完成を取り消してやり直したときも同じ番号を使う */
async function prepareLot(tx: Prisma.TransactionClient, context: ServiceContext, movement: NewMovement) {
  const { producedOn = movement.movedOn, productionOrderId, notes = "" } = movement.newLot ?? {};
  const existing = productionOrderId ? await tx.lot.findUnique({ where: { productionOrderId } }) : null;
  if (existing) {
    return tx.lot.update({ where: { id: existing.id }, data: { producedOn: fromIsoDate(producedOn) } });
  }
  return tx.lot.create({
    data: {
      number: await nextDocumentNumber(tx, "L", producedOn),
      itemId: movement.itemId,
      producedOn: fromIsoDate(producedOn),
      productionOrderId,
      notes: notes.slice(0, 200),
      createdAt: context.now,
    },
  });
}

async function assignLots(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  movement: NewMovement,
  quantity: Decimal,
): Promise<LotPart[]> {
  if (movement.lotId) return [{ lotId: movement.lotId, quantity }];
  if (quantity.isNegative()) return pickLots(tx, movement, quantity.neg());
  return [{ lotId: (await prepareLot(tx, context, movement)).id, quantity }];
}

async function changeLotBalance(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  { lotId, quantity }: LotPart,
  item: { id: string; name: string; unit: string },
) {
  if (!lotId) return;
  const lot = await tx.lot.findUnique({ where: { id: lotId }, include: { balances: { where: { warehouseId } } } });
  if (lot?.itemId !== item.id) throw new BusinessError(`「${item.name}」のロットが見つかりません。画面を再読み込みしてください。`);
  const before = toDecimal(lot.balances[0]?.quantity ?? 0);
  const after = before.add(quantity);
  if (after.isNegative()) {
    throw new BusinessError(
      `ロット ${lot.number} の在庫が不足しています。${item.name}: 在庫 ${formatDecimal(before)}${item.unit}、必要 ${formatDecimal(quantity.abs())}${item.unit}`,
    );
  }
  await tx.lotBalance.upsert({
    where: { lotId_warehouseId: { lotId, warehouseId } },
    create: { lotId, warehouseId, quantity: after.toString() },
    update: { quantity: after.toString() },
  });
}

/** 入出庫を記録し、記録した行を返す */
export async function postMovements(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  movements: NewMovement[],
) {
  const posted: Prisma.StockMovementGetPayload<object>[] = [];
  if (movements.length === 0) return posted;
  await assertOpenPeriod(
    tx,
    movements.map((movement) => movement.movedOn),
    "在庫の入出庫",
  );
  const stocks = await lockStocks(
    tx,
    movements.map((movement) => movement.itemId),
  );
  const items = await tx.item.findMany({ where: { id: { in: [...stocks.keys()] } } });
  const starting = new Map([...stocks].map(([itemId, stock]) => [itemId, stock.quantity]));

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
    const changesCost =
      movement.unitCost !== undefined &&
      (isInbound || movement.reversesId !== undefined || movement.type === "PURCHASE_RETURN");
    const unitCost = changesCost ? toDecimal(movement.unitCost!) : currentCost;
    stock.averageCost = nextAverageCost({ ...stock, averageCost: currentCost }, quantity, unitCost);
    stock.quantity = stock.quantity.add(quantity);

    await tx.stockBalance.upsert({
      where: { itemId_warehouseId: key },
      create: { ...key, quantity: after.toString() },
      update: { quantity: after.toString() },
    });
    const parts: LotPart[] =
      item.type === "PRODUCT" ? await assignLots(tx, context, movement, quantity) : [{ lotId: null, quantity }];
    let running = before;
    for (const part of parts) {
      running = running.add(part.quantity);
      await changeLotBalance(tx, movement.warehouseId, part, item);
      posted.push(
        await tx.stockMovement.create({
          data: {
            type: movement.type,
            itemId: movement.itemId,
            lotId: part.lotId,
            warehouseId: movement.warehouseId,
            movedOn: fromIsoDate(movement.movedOn),
            quantity: part.quantity.toString(),
            unitCost: unitCost.toString(),
            amount: part.quantity.mul(unitCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString(),
            balanceAfter: running.toString(),
            reason: movement.reason?.slice(0, 200) ?? "",
            goodsReceiptLineId: movement.goodsReceiptLineId,
            purchaseReturnLineId: movement.purchaseReturnLineId,
            productionOrderId: movement.productionOrderId,
            inspectionId: movement.inspectionId,
            shipmentLineId: movement.shipmentLineId,
            saleLineId: movement.saleLineId,
            stocktakeLineId: movement.stocktakeLineId,
            reversesId: movement.reversesId,
            createdById: context.actor?.id ?? null,
            createdAt: context.now,
          },
        }),
      );
    }
  }

  for (const [itemId, stock] of stocks) {
    await tx.itemStock.update({
      where: { itemId },
      data: { quantity: stock.quantity.toString(), averageCost: stock.averageCost.toString() },
    });
  }
  await alertLowStock(
    tx,
    context,
    items,
    new Map([...stocks].map(([itemId, stock]) => [itemId, { before: starting.get(itemId)!, after: stock.quantity }])),
  );
  return posted;
}

/**
 * 返品や製造からの戻しで、出て行ったときと同じロットに戻すための割り振り。
 * where には、出庫と、既に戻した分の行を指定する。複数のロットで出庫したときは、製造日の新しいものから戻す。
 */
export async function partsToReturn(
  tx: Prisma.TransactionClient,
  where: Prisma.StockMovementWhereInput,
  quantity: Decimal,
): Promise<{ lotId?: string; quantity: Decimal }[]> {
  const rows = await tx.stockMovement.findMany({
    where: { ...where, lotId: { not: null } },
    include: { lot: true },
    orderBy: [{ lot: { producedOn: "desc" } }, { lot: { number: "desc" } }],
  });
  if (rows.length === 0) return [{ quantity }];
  const lots = [...Map.groupBy(rows, (row) => row.lotId!)].map(([lotId, group]) => ({
    lotId,
    quantity: sum(group.map((row) => row.quantity)).neg(),
  }));
  const { parts, rest } = takeInOrder(lots, quantity);
  if (!rest.isZero()) throw new BusinessError("戻す数が、出庫したロットの数を超えています。");
  return parts.map((part) => ({ lotId: part.row.lotId, quantity: part.quantity }));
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
  return postMovements(
    tx,
    context,
    rows.map((row) => ({
      type: row.type,
      itemId: row.itemId,
      lotId: row.lotId ?? undefined,
      warehouseId: row.warehouseId,
      movedOn: options.movedOn,
      quantity: row.quantity.neg(),
      unitCost: row.unitCost,
      reason: options.reason,
      goodsReceiptLineId: row.goodsReceiptLineId ?? undefined,
      purchaseReturnLineId: row.purchaseReturnLineId ?? undefined,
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
