import "server-only";
import { fitsUnit } from "@/features/items/schema";
import { type SaleDetail, saleInclude } from "@/features/sales/queries";
import {
  type AcceptShipmentInput,
  SALE_TYPE_LABELS,
  type SalesChargeInput,
  type SalesDiscountInput,
  type SalesReturnInput,
} from "@/features/sales/schema";
import { loadShipmentForUpdate } from "@/features/shipments/lock";
import type { ShipmentDetail } from "@/features/shipments/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { type Decimal, lineAmount, salesAmount, sum, taxRateLabel, toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { type DbClient, db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { type NewMovement, partsToReturn, postMovements, reverseMovements } from "@/server/stock";
import { assertOpenPeriod } from "@/server/closing";

/**
 * 売上の計上と取消。
 * 同じ得意先の売上・請求・入金は、得意先の行をロックして 1 つずつ処理する。
 */

type NewSaleLine = Omit<Prisma.SaleLineUncheckedCreateWithoutSaleInput, "lineNumber">;

type NewSale = Omit<
  Prisma.SaleUncheckedCreateInput,
  "number" | "salesDate" | "amount" | "cost" | "lines" | "createdById" | "createdAt"
> & { salesDate: string; lines: NewSaleLine[] };

async function createSale(tx: Prisma.TransactionClient, context: ServiceContext, { lines, salesDate, ...data }: NewSale) {
  await assertOpenPeriod(tx, [salesDate], data.reversesId ? "売上の取消" : "売上");
  const row = await tx.sale.create({
    data: {
      ...data,
      number: await nextDocumentNumber(tx, "SL", salesDate),
      salesDate: fromIsoDate(salesDate),
      amount: sum(lines.map((line) => line.amount as string)).toString(),
      cost: sum(lines.map((line) => line.cost as string)).toString(),
      createdById: context.actor?.id ?? null,
      createdAt: context.now,
      lines: { create: lines.map((line, index) => ({ ...line, lineNumber: index + 1 })) },
    },
    include: saleInclude,
  });
  const kind = SALE_TYPE_LABELS[row.type];
  const label = `${row.number} ${row.customer.name}`;
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "sale",
    entityId: row.id,
    entityLabel: label,
    summary: row.reverses
      ? `${kind}「${row.reverses.number}」を赤伝「${label}」で取り消しました`
      : `${kind}「${label}」を計上しました`,
    changes: {
      "金額(税抜)": { before: "", after: formatYen(row.amount) },
      ...(row.reason && { 理由: { before: "", after: row.reason } }),
    },
  });
  return row;
}

/** 出荷した明細を売上にする。得意先の行をロックし、在庫を減らしたあとに呼ぶこと */
export async function postShipmentSale(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  shipment: ShipmentDetail,
  salesDate: string,
) {
  const movements = await tx.stockMovement.findMany({
    where: { shipmentLine: { shipmentId: shipment.id }, reversesId: null },
  });
  const unstocked = shipment.salesOrder.linksInventory
    ? []
    : shipment.lines.filter((line) => !movements.some((row) => row.shipmentLineId === line.id));
  const unitCosts = await productionUnitCosts(tx, unstocked);
  const costOf = (line: ShipmentDetail["lines"][number]) => {
    const unitCost = unitCosts.get(line.salesOrderLineId);
    if (unitCost) return unitCost.mul(toDecimal(line.quantity)).toDecimalPlaces(2);
    return sum(movements.filter((row) => row.shipmentLineId === line.id).map((row) => row.amount)).neg();
  };
  return createSale(tx, context, {
    type: "SALE",
    customerId: shipment.customer.id,
    salesOrderId: shipment.salesOrderId,
    shipmentId: shipment.id,
    salesDate,
    lines: shipment.lines.map((line) => {
      const ordered = line.salesOrderLine;
      return {
        shipmentLineId: line.id,
        itemId: ordered.itemId,
        name: ordered.name,
        specification: ordered.specification,
        quantity: line.quantity.toString(),
        unit: ordered.unit,
        unitPrice: ordered.unitPrice.toString(),
        discountRate: ordered.discountRate.toString(),
        amount: salesAmount(line.quantity, ordered).toString(),
        taxRate: ordered.taxRate,
        cost: costOf(line).toString(),
      };
    }),
  });
}

/** 在庫を通さない明細の原価。その明細の指示書で確定した実際原価を使い、指示書がなければ標準原価とする */
async function productionUnitCosts(
  tx: Prisma.TransactionClient,
  lines: ShipmentDetail["lines"],
): Promise<Map<string, Decimal>> {
  const rows = await tx.salesOrderLine.findMany({
    where: { id: { in: lines.map((line) => line.salesOrderLineId) } },
    include: {
      item: { select: { standardCost: true } },
      productionOrders: {
        where: { status: "COMPLETED" },
        select: { completedQuantity: true, costs: { where: { cancelledAt: null }, select: { totalCost: true } } },
      },
    },
  });
  return new Map(
    rows.map((row) => {
      const quantity = sum(row.productionOrders.map((order) => order.completedQuantity));
      const total = sum(row.productionOrders.flatMap((order) => order.costs.map((cost) => cost.totalCost)));
      return [row.id, quantity.gt(0) ? total.div(quantity) : toDecimal(row.item.standardCost)];
    }),
  );
}

async function loadSaleForUpdate(tx: Prisma.TransactionClient, id: string): Promise<SaleDetail> {
  const found = await tx.sale.findUnique({ where: { id } });
  if (!found) throw new BusinessError("対象の売上が見つかりません。");
  await lockRow(tx, "customers", found.customerId);
  return tx.sale.findUniqueOrThrow({ where: { id }, include: saleInclude });
}

const activeAdjustments = (sale: SaleDetail) => sale.adjustments.filter((row) => !row.reversesId && !row.reversedBy);

/** 金額を反対にした売上(赤伝)を計上する。請求したあとは取り消せない */
export async function reverseSale(tx: Prisma.TransactionClient, context: ServiceContext, id: string, reason: string) {
  const sale = await loadSaleForUpdate(tx, id);
  const kind = SALE_TYPE_LABELS[sale.type];
  if (sale.reversesId || sale.reversedBy) throw new BusinessError(`この${kind}は、既に取り消しています。`);
  const invoice = sale.invoices[0]?.invoice;
  if (invoice) {
    throw new BusinessError(
      `${kind}「${sale.number}」は請求「${invoice.number}」に含まれているため、取り消せません。請求を取り消すか、返品・値引を登録してください。`,
    );
  }
  const adjustment = activeAdjustments(sale)[0];
  if (adjustment) {
    throw new BusinessError(
      `${SALE_TYPE_LABELS[adjustment.type]}「${adjustment.number}」があるため、取り消せません。先にそちらを取り消してください。`,
    );
  }
  return createSale(tx, context, {
    type: sale.type,
    customerId: sale.customerId,
    salesOrderId: sale.salesOrderId,
    shipmentId: sale.shipmentId,
    originalId: sale.originalId,
    reversesId: sale.id,
    // 締めていない売上だけを取り消せるので、元の日付で打ち消し、月次の集計をそろえる
    salesDate: toIsoDate(sale.salesDate),
    reason: reason.slice(0, 500),
    lines: sale.lines.map((line) => ({
      shipmentLineId: line.shipmentLineId,
      itemId: line.itemId,
      name: line.name,
      specification: line.specification,
      quantity: line.quantity.neg().toString(),
      unit: line.unit,
      unitPrice: line.unitPrice.toString(),
      discountRate: line.discountRate.toString(),
      amount: line.amount.neg().toString(),
      taxRate: line.taxRate,
      cost: line.cost.neg().toString(),
    })),
  });
}

/** 検収を登録し、検収日で売上を計上する */
export async function acceptShipment(context: ServiceContext, { acceptedOn, ...target }: AcceptShipmentInput) {
  return db.$transaction(async (tx) => {
    const shipment = await loadShipmentForUpdate(tx, target);
    if (shipment.cancelledAt || shipment.recognition !== "ACCEPTANCE" || shipment.acceptedOn) {
      throw new BusinessError("検収待ちの出荷ではありません。");
    }
    const dateError =
      acceptedOn > businessToday(nowOf(context))
        ? "今日までの日付を入力してください。"
        : acceptedOn < toIsoDate(shipment.shippedOn)
          ? "出荷日以降の日付を入力してください。"
          : null;
    if (dateError) throw new BusinessError(dateError, { acceptedOn: dateError });
    await lockRow(tx, "customers", shipment.customerId);
    await tx.shipment.update({
      where: { id: shipment.id },
      data: { acceptedOn: fromIsoDate(acceptedOn), version: { increment: 1 } },
    });
    const sale = await postShipmentSale(tx, context, shipment, acceptedOn);
    await auditStatusChange(tx, context, {
      entityType: "shipment",
      entityId: shipment.id,
      label: `${shipment.number} ${shipment.customer.name}`,
      summary: `出荷「${shipment.number} ${shipment.customer.name}」の検収を登録しました`,
      before: "検収待ち",
      after: "検収済",
      details: { 検収日: acceptedOn, 売上番号: sale.number },
    });
    return { id: sale.id, number: sale.number };
  });
}

export async function cancelAcceptance(
  context: ServiceContext,
  target: { id: string; version: number },
  reason: string,
) {
  await db.$transaction(async (tx) => {
    const shipment = await loadShipmentForUpdate(tx, target);
    if (!shipment.acceptedOn) throw new BusinessError("検収済の出荷ではありません。");
    const sale = shipment.sales.find((row) => row.type === "SALE" && !row.reversesId && !row.reversedBy)!;
    await reverseSale(tx, context, sale.id, `検収の取消: ${reason}`);
    await tx.shipment.update({ where: { id: shipment.id }, data: { acceptedOn: null, version: { increment: 1 } } });
    await auditStatusChange(tx, context, {
      entityType: "shipment",
      entityId: shipment.id,
      label: `${shipment.number} ${shipment.customer.name}`,
      summary: `出荷「${shipment.number} ${shipment.customer.name}」の検収を取り消しました`,
      before: "検収済",
      after: "検収待ち",
      details: { 取消理由: reason },
    });
  });
}

/** 返品・値引・増額の対象にできる売上か */
async function loadAdjustable(tx: Prisma.TransactionClient, context: ServiceContext, id: string, salesDate: string) {
  const sale = await loadSaleForUpdate(tx, id);
  if (sale.type !== "SALE" || sale.reversesId || sale.reversedBy) {
    throw new BusinessError("取り消していない売上だけ、返品・値引・増額を登録できます。");
  }
  const dateError =
    salesDate > businessToday(nowOf(context))
      ? "今日までの日付を入力してください。"
      : salesDate < toIsoDate(sale.salesDate)
        ? "売上の計上日以降の日付を入力してください。"
        : null;
  if (dateError) throw new BusinessError(dateError, { salesDate: dateError });
  return sale;
}

/** 返品と値引を引いたあとの、税率ごとの残り */
export const remainingAmount = (sale: SaleDetail, taxRate: number): Decimal =>
  sum(
    [...sale.lines, ...activeAdjustments(sale).flatMap((row) => row.lines)]
      .filter((line) => line.taxRate === taxRate)
      .map((line) => line.amount),
  );

/** 明細ごとの、まだ返品されていない数と金額 */
export function returnableOf(sale: SaleDetail, line: SaleDetail["lines"][number]) {
  const returned = activeAdjustments(sale)
    .filter((row) => row.type === "RETURN")
    .flatMap((row) => row.lines)
    .filter((row) => row.shipmentLineId === line.shipmentLineId);
  return {
    quantity: sum([line.quantity, ...returned.map((row) => row.quantity)]),
    amount: sum([line.amount, ...returned.map((row) => row.amount)]),
  };
}

/**
 * 代わりの品を出荷する返品で、返品した数を受注残に戻す(direction 1)。返品を取り消すときは、元に戻す(-1)。
 * 受注の行をロックしてから呼ぶこと(出荷と同じく、受注 → 得意先の順にロックする)。
 */
async function moveOrderBacklog(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  returned: { id: string; number: string; salesOrderId: string },
  direction: 1 | -1,
) {
  const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: returned.salesOrderId }, include: { lines: true } });
  const lines = await tx.saleLine.findMany({
    where: { saleId: returned.id },
    select: { name: true, unit: true, quantity: true, shipmentLine: { select: { salesOrderLineId: true } } },
  });
  const shipped = new Map(order.lines.map((line) => [line.id, line.shippedQuantity]));
  for (const line of lines) {
    const ordered = order.lines.find((row) => row.id === line.shipmentLine?.salesOrderLineId)!;
    // 返品の数量は負。受注残に戻すときは出荷済の数を減らす
    const next = shipped.get(ordered.id)!.add(line.quantity.mul(direction));
    if (next.gt(ordered.quantity)) {
      throw new BusinessError(
        `受注「${order.number}」の${line.name}は、代わりの品を既に出荷しているため、返品を取り消せません。先にその出荷を取り消してください。`,
      );
    }
    shipped.set(ordered.id, next);
  }
  for (const [id, quantity] of shipped) {
    await tx.salesOrderLine.update({ where: { id }, data: { shippedQuantity: quantity } });
  }
  const isCompleted = order.lines.every((line) => shipped.get(line.id)!.gte(line.quantity));
  const status = isCompleted ? "COMPLETED" : "CONFIRMED";
  await tx.salesOrder.update({ where: { id: order.id }, data: { status, version: { increment: 1 } } });
  const quantities = lines.map((line) => `${line.name} ${formatDecimal(line.quantity.abs())}${line.unit}`).join("、");
  await auditStatusChange(tx, context, {
    entityType: "salesOrder",
    entityId: order.id,
    label: order.number,
    summary:
      direction === 1
        ? `返品「${returned.number}」で、代わりの品を出荷するため、受注残に戻しました(${quantities})`
        : `返品「${returned.number}」の取消で、受注残に戻した数を元に戻しました(${quantities})`,
    before: order.status === "COMPLETED" ? "出荷済" : "確定",
    after: status === "COMPLETED" ? "出荷済" : "確定",
    details: { 返品: returned.number },
  });
}

/** 在庫から出した明細。在庫と連動しない受注の明細は含めない */
export async function stockedLineIds(client: DbClient, sale: SaleDetail): Promise<Set<string>> {
  const rows = await client.stockMovement.findMany({
    where: { shipmentLineId: { in: sale.lines.flatMap((line) => line.shipmentLineId ?? []) } },
    select: { shipmentLineId: true },
  });
  return new Set(rows.map((row) => row.shipmentLineId!));
}

export async function createSalesReturn(context: ServiceContext, input: SalesReturnInput) {
  return db.$transaction(async (tx) => {
    if (input.reship) {
      const found = await tx.sale.findUnique({ where: { id: input.originalId }, select: { salesOrderId: true } });
      if (found) {
        await lockRow(tx, "sales_orders", found.salesOrderId);
        const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: found.salesOrderId } });
        if (order.closeReason) {
          const message = "残りの出荷を打ち切った受注のため、代わりの品は、新しい受注で出荷してください";
          throw new BusinessError(`${message}。`, { reship: message });
        }
      }
    }
    const sale = await loadAdjustable(tx, context, input.originalId, input.salesDate);
    // 在庫から出していない売上の返品は、在庫にも戻さない
    const stocked = await stockedLineIds(tx, sale);
    const warehouse =
      stocked.size > 0 && input.warehouseId && (await tx.warehouse.findUnique({ where: { id: input.warehouseId } }));
    if (stocked.size > 0 && input.warehouseId && (!warehouse || !warehouse.isActive)) {
      const message = "使用中の倉庫を選択してください。";
      throw new BusinessError(message, { warehouseId: message });
    }
    const seen = new Set<string>();
    const lines = input.lines.flatMap((row, index) => {
      if (row.quantity === "0") return [];
      const line = sale.lines.find((item) => item.id === row.saleLineId);
      if (!line || seen.has(line.id)) throw new BusinessError("売上の明細が見つかりません。画面を再読み込みしてください。");
      seen.add(line.id);
      const quantity = toDecimal(row.quantity);
      const rest = returnableOf(sale, line);
      const problem = !fitsUnit(row.quantity, line.unit)
        ? `${line.unit}単位の整数で入力してください`
        : quantity.gt(rest.quantity)
          ? `返品できる数(${formatDecimal(rest.quantity)}${line.unit})を超えています`
          : null;
      if (problem) throw new BusinessError(`${line.name}: ${problem}。`, { [`lines.${index}.quantity`]: problem });
      const unitCost = toDecimal(line.cost).div(toDecimal(line.quantity)).toDecimalPlaces(4);
      return [
        {
          itemId: line.itemId!,
          unitCost,
          data: {
            shipmentLineId: line.shipmentLineId,
            itemId: line.itemId,
            name: line.name,
            specification: line.specification,
            quantity: quantity.neg().toString(),
            unit: line.unit,
            unitPrice: line.unitPrice.toString(),
            discountRate: line.discountRate.toString(),
            // 残りをすべて返品するときは、端数が残らないように残額を使う
            amount: (quantity.eq(rest.quantity) ? rest.amount : salesAmount(quantity, line)).neg().toString(),
            taxRate: line.taxRate,
            // 在庫に戻さない分は、原価の負担が残る
            cost: warehouse && stocked.has(line.shipmentLineId!) ? quantity.mul(unitCost).toDecimalPlaces(2).neg().toString() : "0",
          },
        },
      ];
    });
    for (const taxRate of new Set(lines.map((row) => row.data.taxRate))) {
      const returned = sum(lines.filter((row) => row.data.taxRate === taxRate).map((row) => row.data.amount));
      const rest = remainingAmount(sale, taxRate);
      if (rest.add(returned).isNegative()) {
        throw new BusinessError(
          `返品の金額(${formatYen(returned.neg())})が、値引後の残り(${formatYen(rest)})を超えます。先に値引を取り消してください。`,
        );
      }
    }
    const row = await createSale(tx, context, {
      type: "RETURN",
      customerId: sale.customerId,
      salesOrderId: sale.salesOrderId,
      shipmentId: sale.shipmentId,
      originalId: sale.id,
      salesDate: input.salesDate,
      reason: input.reason,
      reopensOrder: input.reship,
      lines: lines.map((line) => line.data),
    });
    if (input.reship) await moveOrderBacklog(tx, context, row, 1);
    if (warehouse) {
      const movements: NewMovement[] = [];
      for (const [index, line] of row.lines.entries()) {
        const shipmentLineId = line.shipmentLineId!;
        if (!stocked.has(shipmentLineId)) continue;
        const shipped = { OR: [{ shipmentLineId }, { saleLine: { shipmentLineId } }] };
        const parts = await partsToReturn(tx, shipped, toDecimal(line.quantity).neg());
        movements.push(
          ...parts.map((part) => ({
            ...part,
            type: "SALES_RETURN" as const,
            itemId: lines[index]!.itemId,
            warehouseId: warehouse.id,
            movedOn: input.salesDate,
            unitCost: lines[index]!.unitCost,
            reason: `${row.number} ${row.customer.name}`,
            saleLineId: line.id,
          })),
        );
      }
      await postMovements(tx, context, movements);
    }
    return { id: row.id, number: row.number };
  });
}

export async function createSalesDiscount(context: ServiceContext, input: SalesDiscountInput) {
  return db.$transaction(async (tx) => {
    const sale = await loadAdjustable(tx, context, input.originalId, input.salesDate);
    const rest = remainingAmount(sale, input.taxRate);
    if (toDecimal(input.amount).gt(rest)) {
      const message = `値引できる金額(${taxRateLabel(input.taxRate)}の残り ${formatYen(rest)})を超えています。`;
      throw new BusinessError(message, { amount: message });
    }
    const row = await createSale(tx, context, {
      type: "DISCOUNT",
      customerId: sale.customerId,
      salesOrderId: sale.salesOrderId,
      shipmentId: sale.shipmentId,
      originalId: sale.id,
      salesDate: input.salesDate,
      reason: input.reason,
      lines: [
        {
          name: `値引(${sale.number} 分)`,
          quantity: "-1",
          unit: "式",
          unitPrice: input.amount,
          amount: `-${input.amount}`,
          taxRate: input.taxRate,
          cost: "0",
        },
      ],
    });
    return { id: row.id, href: `/sales/${row.id}` };
  });
}

/**
 * 追加請求を計上する。型代・送料・設計費などのほか、売上を選んだ場合は単価の訂正による増額として扱う。
 * 在庫は動かさず、原価は 0 にする。次の請求に含める
 */
export async function createSalesCharge(context: ServiceContext, input: SalesChargeInput) {
  return db.$transaction(async (tx) => {
    const found = await tx.salesOrder.findUnique({ where: { id: input.salesOrderId } });
    if (!found) throw new BusinessError("対象の受注が見つかりません。");
    await lockRow(tx, "customers", found.customerId);
    const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: found.id } });
    if (!["CONFIRMED", "COMPLETED"].includes(order.status)) {
      throw new BusinessError("確定した受注か、出荷を終えた受注だけ、追加請求を登録できます。");
    }
    const original = input.originalId ? await loadAdjustable(tx, context, input.originalId, input.salesDate) : null;
    if (original && original.salesOrderId !== order.id) {
      throw new BusinessError("増額する売上が、受注と一致しません。画面を再読み込みしてください。");
    }
    const dateError =
      input.salesDate > businessToday(nowOf(context))
        ? "今日までの日付を入力してください。"
        : input.salesDate < toIsoDate(order.orderDate)
          ? "受注日以降の日付を入力してください。"
          : null;
    if (dateError) throw new BusinessError(dateError, { salesDate: dateError });
    const amount = lineAmount(input.quantity, input.unitPrice);
    if (amount.lte(0)) {
      const message = "金額が 1 円以上になるように入力してください";
      throw new BusinessError(`${message}。`, { unitPrice: message });
    }
    const row = await createSale(tx, context, {
      type: "CHARGE",
      customerId: order.customerId,
      salesOrderId: order.id,
      shipmentId: original?.shipmentId ?? null,
      originalId: original?.id ?? null,
      salesDate: input.salesDate,
      reason: input.reason,
      lines: [
        {
          name: input.name,
          quantity: input.quantity,
          unit: input.unit,
          unitPrice: input.unitPrice,
          amount: amount.toString(),
          taxRate: input.taxRate,
          cost: "0",
        },
      ],
    });
    return { id: row.id, href: `/sales/${row.id}` };
  });
}

/** 返品や値引の誤りを取り消す。売上の取消は、出荷か検収の取消から行う */
export async function cancelAdjustment(context: ServiceContext, id: string, reason: string) {
  await db.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({ where: { id } });
    if (sale?.type === "SALE") {
      throw new BusinessError("売上は、出荷または検収を取り消すと、取り消されます。");
    }
    if (sale?.reopensOrder) await lockRow(tx, "sales_orders", sale.salesOrderId);
    const reversal = await reverseSale(tx, context, id, reason);
    if (sale?.reopensOrder) await moveOrderBacklog(tx, context, sale, -1);
    await reverseMovements(
      tx,
      context,
      { saleLine: { saleId: id } },
      { movedOn: businessToday(nowOf(context)), reason: `${reversal.reverses!.number} の取消: ${reason}` },
    );
  });
}
