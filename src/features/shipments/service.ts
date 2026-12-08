import "server-only";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { postShipmentSale, reverseSale } from "@/features/sales/service";
import { loadShipmentForUpdate } from "@/features/shipments/lock";
import { type ShipmentDetail, shipmentInclude } from "@/features/shipments/queries";
import { SHIPMENT_STATUS, type ShipmentInput, shipmentStatusOf } from "@/features/shipments/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { assertStatus } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { postMovements, reverseMovements } from "@/server/stock";

type Target = { id: string; version: number };

const labelOf = (row: Pick<ShipmentDetail, "number" | "customer">) => `${row.number} ${row.customer.name}`;

/** 同じ受注への出荷が重ならないよう、受注の行をロックして読み込む */
async function loadOrderForUpdate(tx: Prisma.TransactionClient, id: string) {
  await lockRow(tx, "sales_orders", id);
  return tx.salesOrder.findUniqueOrThrow({
    where: { id },
    include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
  });
}

export async function createShipment(context: ServiceContext, input: ShipmentInput) {
  return db.$transaction(async (tx) => {
    const order = await loadOrderForUpdate(tx, input.salesOrderId);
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
        recognition: order.customer.salesRecognition,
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
    await postMovements(
      tx,
      context,
      shipment.lines.map((line) => ({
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
      summary: `受注「${order.number}」の出荷「${labelOf(shipment)}」を登録しました`,
      changes: Object.fromEntries(
        lines.map(({ ordered, quantity }) => [ordered.name, { before: "", after: `${quantity}${ordered.unit}` }]),
      ),
    });
    if (order.createdById && order.createdById !== context.actor?.id) {
      await notify(tx, context, [order.createdById], {
        category: "SALES",
        title: isCompleted ? "受注した製品をすべて出荷しました" : "受注した製品を一部出荷しました",
        body: `${order.number} ${order.subject}(${order.customer.name})`,
        href: `/shipments/${shipment.id}`,
      });
    }
    return { id: shipment.id, number: shipment.number };
  });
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
