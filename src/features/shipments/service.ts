import "server-only";
import { listReservations } from "@/features/inventory/order-reservations";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { saleableOf } from "@/features/sales-orders/progress";
import { salesOrderInclude } from "@/features/sales-orders/queries";
import { postShipmentSale, reverseSale } from "@/features/sales/service";
import { loadShipmentForUpdate } from "@/features/shipments/lock";
import { type ShipmentDetail, shipmentInclude } from "@/features/shipments/queries";
import { SHIPMENT_STATUS, type ShipmentInput, shipmentStatusOf } from "@/features/shipments/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { assertStatus, usersWithPermission } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { defaultWarehouse, postMovements, reverseMovements } from "@/server/stock";

type Target = { id: string; version: number };

const labelOf = (row: Pick<ShipmentDetail, "number" | "customer">) => `${row.number} ${row.customer.name}`;

/** 同じ受注への出荷が重ならないよう、受注の行をロックして読み込む */
async function loadOrderForUpdate(tx: Prisma.TransactionClient, id: string, version: number) {
  await lockRow(tx, "sales_orders", id, version);
  return tx.salesOrder.findUniqueOrThrow({
    where: { id },
    include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
  });
}

export async function createShipment(context: ServiceContext, input: ShipmentInput) {
  return db.$transaction((tx) => createIn(tx, context, input));
}

/**
 * 在庫と連動しない受注で、完成した分の売上を 1 回の操作で計上する。
 * 売上は出荷に結び付けて記録するため、計上日に出荷したものとして登録する。検収を待たずに、その日の売上にする。
 */
export async function recordOrderSale(
  context: ServiceContext,
  { id, version, salesDate }: { id: string; version: number; salesDate: string },
) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "sales_orders", id, version);
    const order = await tx.salesOrder.findUniqueOrThrow({ where: { id }, include: salesOrderInclude });
    assertStatus(order.status, ["CONFIRMED"], "確定した受注だけ、売上を計上できます。");
    if (order.linksInventory) {
      throw new BusinessError("在庫と連動する受注の売上は、出荷を登録すると計上されます。");
    }
    const lines = order.lines.map((line) => ({
      salesOrderLineId: line.id,
      quantity: saleableOf(line).toString(),
    }));
    if (lines.every((line) => line.quantity === "0")) {
      throw new BusinessError("売上にできる製品がありません。指示書を完成にしてから計上してください。");
    }
    const warehouse = await defaultWarehouse(tx, "PRODUCT");
    const created = await createIn(
      tx,
      context,
      {
        salesOrderId: id,
        orderVersion: version,
        warehouseId: warehouse.id,
        shippedOn: salesDate,
        deliveryPlace: order.deliveryPlace,
        carrier: "",
        trackingNumber: "",
        notes: "",
        reservedReason: "",
        lines,
      },
      { isSaleOnly: true },
    );
    const sale = await tx.sale.findFirstOrThrow({ where: { shipmentId: created.id }, select: { number: true } });
    return { message: `売上を計上しました(${sale.number})` };
  });
}

async function createIn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: ShipmentInput,
  /** 出荷の画面を使わず、完成した分をそのまま売上にするとき。計上の基準は、得意先の設定によらず出荷日とする */
  { isSaleOnly = false } = {},
) {
  const order = await loadOrderForUpdate(tx, input.salesOrderId, input.orderVersion);
  assertStatus(order.status, ["CONFIRMED"], "確定した受注だけ、出荷を登録できます。");
  const dateError =
    input.shippedOn > businessToday(nowOf(context))
      ? "今日までの日付を入力してください。"
      : input.shippedOn < toIsoDate(order.orderDate)
        ? "受注日以降の日付を入力してください。"
        : null;
  if (dateError) throw new BusinessError(dateError, { shippedOn: dateError });
  const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
  if (!warehouse?.isActive) {
    const message = "使用中の倉庫を選択してください。";
    throw new BusinessError(message, { warehouseId: message });
  }

  const seen = new Set<string>();
  const lines = input.lines.flatMap((line, index) => {
    if (line.quantity === "0") return [];
    const ordered = order.lines.find((row) => row.id === line.salesOrderLineId);
    if (!ordered || seen.has(ordered.id)) {
      throw new BusinessError("受注の明細が変更されています。画面を再読み込みしてください。");
    }
    seen.add(ordered.id);
    const remaining = ordered.quantity.sub(ordered.shippedQuantity);
    const problem = !fitsUnit(line.quantity, ordered.unit)
      ? `${ordered.unit}単位の整数で入力してください`
      : toDecimal(line.quantity).gt(toDecimal(remaining))
        ? `受注残(${formatDecimal(remaining)}${ordered.unit})を超えています`
        : null;
    if (problem) throw new BusinessError(`${ordered.name}: ${problem}。`, { [`lines.${index}.quantity`]: problem });
    return [{ ordered, quantity: line.quantity, lotId: line.lotId }];
  });

  const shipment = await tx.shipment.create({
    data: {
      number: await nextDocumentNumber(tx, "SH", input.shippedOn),
      salesOrderId: order.id,
      customerId: order.customerId,
      warehouseId: warehouse.id,
      shippedOn: fromIsoDate(input.shippedOn),
      deliveryPlace: input.deliveryPlace,
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      notes: input.notes,
      recognition: isSaleOnly ? "SHIPMENT" : order.customer.salesRecognition,
      createdById: context.actor?.id,
      createdAt: context.now,
      lines: {
        create: lines.map(({ ordered, quantity }, index) => ({
          lineNumber: index + 1,
          salesOrderLineId: ordered.id,
          quantity,
        })),
      },
    },
    include: shipmentInclude,
  });
  for (const { ordered, quantity } of lines) {
    await tx.salesOrderLine.update({
      where: { id: ordered.id },
      data: { shippedQuantity: { increment: quantity } },
    });
  }
  // 得意先のロックは在庫より先に取る
  if (shipment.recognition === "SHIPMENT") await lockRow(tx, "customers", order.customerId);
  // 在庫と連動しない受注でも、在庫から出荷することにした明細は、在庫から引く
  const usesStock = (line: { fromStock: boolean }) => order.linksInventory || line.fromStock;
  const stocked = lines.filter(({ ordered }) => usesStock(ordered));
  await postMovements(
    tx,
    context,
    shipment.lines.filter((line) => usesStock(line.salesOrderLine)).map((line) => ({
      type: "SHIPMENT" as const,
      itemId: line.salesOrderLine.itemId,
      warehouseId: warehouse.id,
      lotId: lines.find(({ ordered }) => ordered.id === line.salesOrderLineId)?.lotId,
      salesOrderLineId: line.salesOrderLineId,
      movedOn: input.shippedOn,
      quantity: line.quantity.neg(),
      reason: labelOf(shipment),
      shipmentLineId: line.id,
    })),
  );
  const taken = await takeReserved(tx, order.id, stocked);
  if (taken.length > 0 && !input.reservedReason) {
    const [first] = taken;
    const message = `「${first!.name}」の在庫のうち${formatDecimal(first!.reserved)}${first!.unit}は、ほかの受注(${first!.orders.map((row) => row.number).join("、")})のために製造した分です。この受注に出荷できるのは、${formatDecimal(first!.free)}${first!.unit}までです。先に出荷する場合は、理由を入力してください。`;
    throw new BusinessError(message, { reservedReason: "理由を入力してください" });
  }
  if (shipment.recognition === "SHIPMENT") await postShipmentSale(tx, context, shipment, input.shippedOn);

  const isCompleted = order.lines.every((ordered) => {
    const shipped = lines.find((row) => row.ordered.id === ordered.id)?.quantity ?? "0";
    return ordered.shippedQuantity.add(shipped).gte(ordered.quantity);
  });
  await tx.salesOrder.update({
    where: { id: order.id },
    data: { status: isCompleted ? "COMPLETED" : "CONFIRMED", version: { increment: 1 } },
  });

  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "shipment",
    entityId: shipment.id,
    entityLabel: labelOf(shipment),
    summary: isSaleOnly
      ? `受注「${order.number} ${order.customer.name}」の完成した製品を、売上に計上しました`
      : `受注「${order.number}」の出荷「${labelOf(shipment)}」を登録しました`,
    changes: Object.fromEntries([
      ...lines.map(({ ordered, quantity }) => [ordered.name, { before: "", after: `${quantity}${ordered.unit}` }]),
      ...taken.map((row) => [
        `${row.name}のうち、ほかの受注の分`,
        { before: "", after: `${describeTaken(row)} 理由: ${input.reservedReason}` },
      ]),
    ]),
  });
  if (taken.length > 0) await notifyTaken(tx, context, taken, `${order.number}(${order.customer.name})`, input.reservedReason);
  if (order.createdById && order.createdById !== context.actor?.id) {
    await notify(tx, context, [order.createdById], {
      category: "SALES",
      title: `受注した製品を${isCompleted ? "すべて" : "一部"}${isSaleOnly ? "売上に計上しました" : "出荷しました"}`,
      body: `${order.number} ${order.subject}(${order.customer.name})`,
      href: `/shipments/${shipment.id}`,
    });
  }
  return { id: shipment.id, number: shipment.number };
}

type TakenStock = {
  itemId: string;
  name: string;
  unit: string;
  /** ほかの受注のために残しておく数と、その受注 */
  reserved: Decimal;
  orders: { id: string; number: string; createdById: string | null }[];
  /** ほかの受注の分に手を付けずに、出荷できる数 */
  free: Decimal;
  /** ほかの受注の分から出荷する数 */
  quantity: Decimal;
};

/**
 * 出荷したあとの在庫が、ほかの受注のために製造して出荷を待っている数を下回る製品。
 * 在庫の行をロックしたあとに呼ぶため、別の受注の出荷と同時に行っても、同じ在庫を二重に当てにしない。
 */
async function takeReserved(
  tx: Prisma.TransactionClient,
  salesOrderId: string,
  lines: { ordered: { itemId: string; name: string; unit: string }; quantity: string }[],
): Promise<TakenStock[]> {
  const shipped = Map.groupBy(lines, ({ ordered }) => ordered.itemId);
  const itemIds = [...shipped.keys()];
  const stocks = await tx.itemStock.findMany({ where: { itemId: { in: itemIds } } });
  const reservations = await listReservations(tx, itemIds, { exceptOrderId: salesOrderId });
  return itemIds.flatMap((itemId) => {
    const orders = reservations.filter((row) => row.itemId === itemId);
    const reserved = sum(orders.map((row) => row.quantity));
    const after = toDecimal(stocks.find((row) => row.itemId === itemId)?.quantity ?? 0);
    if (after.gte(reserved)) return [];
    const group = shipped.get(itemId)!;
    const quantity = sum(group.map((row) => row.quantity));
    const { name, unit } = group[0]!.ordered;
    const free = Decimal.max(after.add(quantity).sub(reserved), 0);
    return [{ itemId, name, unit, reserved, orders, free, quantity: quantity.sub(free) }];
  });
}

const describeTaken = (row: TakenStock) =>
  `${formatDecimal(row.quantity)}${row.unit}(${row.orders.map((order) => order.number).join("、")}のために製造した分)`;

/** 先に出荷された受注の担当者と、生産管理に、もう一度手配が必要なことを知らせる */
async function notifyTaken(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  taken: TakenStock[],
  destination: string,
  reason: string,
) {
  const planners = await usersWithPermission(tx, "productionPlans.edit");
  for (const row of taken) {
    const recipients = new Set([...planners, ...row.orders.flatMap((order) => order.createdById ?? [])]);
    await notify(
      tx,
      context,
      [...recipients].filter((id) => id !== context.actor?.id),
      {
        category: "PRODUCTION",
        title: "ほかの受注のために製造した製品を出荷しました",
        body: `${row.name} ${describeTaken(row)}を、${destination}に出荷しました。理由: ${reason}`.slice(0, 500),
        href: "/production-plans/requirements",
      },
    );
  }
}

/** 出荷の登録を取り消す。在庫と受注残を戻し、計上した売上は赤伝で打ち消す */
export async function cancelShipment(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const shipment = await loadShipmentForUpdate(tx, target);
    if (shipment.cancelledAt) throw new BusinessError("この出荷は、既に取り消しています。");
    if (shipment.acceptedOn) throw new BusinessError("検収済の出荷は取り消せません。先に検収を取り消してください。");
    const sale = shipment.sales.find((row) => row.type === "SALE" && !row.reversesId && !row.reversedBy);
    if (sale) await reverseSale(tx, context, sale.id, `${shipment.number} の取消: ${reason}`);
    for (const line of shipment.lines) {
      await tx.salesOrderLine.update({
        where: { id: line.salesOrderLineId },
        data: { shippedQuantity: { decrement: line.quantity } },
      });
    }
    await reverseMovements(
      tx,
      context,
      { shipmentLine: { shipmentId: shipment.id } },
      { movedOn: businessToday(nowOf(context)), reason: `${shipment.number} の取消: ${reason}` },
    );
    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        cancelledAt: nowOf(context),
        cancelledById: context.actor?.id ?? null,
        cancelReason: reason,
        version: { increment: 1 },
      },
    });
    await tx.salesOrder.update({
      where: { id: shipment.salesOrderId },
      data: { status: "CONFIRMED", closeReason: "", version: { increment: 1 } },
    });
    await auditStatusChange(tx, context, {
      entityType: "shipment",
      entityId: shipment.id,
      label: labelOf(shipment),
      summary: `出荷「${labelOf(shipment)}」を取り消しました`,
      before: SHIPMENT_STATUS[shipmentStatusOf(shipment)].label,
      after: "取消",
      details: { 取消理由: reason },
    });
  });
}
