import "server-only";
import { goodsReceiptInclude } from "@/features/goods-receipts/queries";
import type { GoodsReceiptInput } from "@/features/goods-receipts/schema";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { applyProgress, loadProductionForUpdate } from "@/features/production/progress";
import { completeOutsourcedOperation } from "@/features/purchase-orders/service";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { lineAmount, sum, toDecimal } from "@/lib/money";
import { assertStatus } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { type NewMovement, postMovements, reverseMovements } from "@/server/stock";

const orderInclude = {
  supplier: { select: { name: true } },
  productionOrder: { select: { linksInventory: true } },
  lines: { orderBy: { lineNumber: "asc" }, include: { operation: true } },
} satisfies Prisma.PurchaseOrderInclude;

/** 同じ発注への入荷が重ならないよう、発注の行をロックして読み込む */
async function loadOrderForUpdate(tx: Prisma.TransactionClient, id: string, version?: number) {
  await lockRow(tx, "purchase_orders", id, version);
  return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
}

export async function createGoodsReceipt(context: ServiceContext, input: GoodsReceiptInput) {
  return db.$transaction(async (tx) => {
    const order = await loadOrderForUpdate(tx, input.purchaseOrderId, input.orderVersion);
    assertStatus(order.status, ["ORDERED"], "発注済の発注だけ、入荷を登録できます。");
    const dateError =
      input.receiptDate > businessToday(nowOf(context))
        ? "今日までの日付を入力してください。"
        : input.receiptDate < toIsoDate(order.orderDate)
          ? "発注日以降の日付を入力してください。"
          : null;
    if (dateError) throw new BusinessError(dateError, { receiptDate: dateError });
    const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!warehouse?.isActive) {
      const message = "使用中の倉庫を選択してください。";
      throw new BusinessError(message, { warehouseId: message });
    }

    const seen = new Set<string>();
    const lines = input.lines.flatMap((line, index) => {
      if (line.deliveredQuantity === "0") return [];
      const ordered = order.lines.find((row) => row.id === line.purchaseOrderLineId);
      if (!ordered || seen.has(ordered.id)) {
        throw new BusinessError("発注の明細が変更されています。画面を再読み込みしてください。");
      }
      seen.add(ordered.id);
      const accepted = toDecimal(line.deliveredQuantity).sub(toDecimal(line.rejectedQuantity));
      if (!fitsUnit(line.deliveredQuantity, ordered.unit) || !fitsUnit(line.rejectedQuantity, ordered.unit)) {
        const message = `${ordered.unit}単位の整数で入力してください`;
        throw new BusinessError(`${ordered.name}: ${message}。`, { [`lines.${index}.deliveredQuantity`]: message });
      }
      const remaining = toDecimal(ordered.quantity).sub(toDecimal(ordered.receivedQuantity));
      if (accepted.gt(remaining)) {
        const message = `受入数が、発注残(${formatDecimal(remaining)}${ordered.unit})を超えています`;
        throw new BusinessError(`${ordered.name}: ${message}。`, { [`lines.${index}.deliveredQuantity`]: message });
      }
      return [{ line, ordered, accepted, amount: lineAmount(accepted, ordered.unitPrice) }];
    });

    const receipt = await tx.goodsReceipt.create({
      data: {
        number: await nextDocumentNumber(tx, "GR", input.receiptDate),
        purchaseOrderId: order.id,
        supplierId: order.supplierId,
        warehouseId: warehouse.id,
        receiptDate: fromIsoDate(input.receiptDate),
        deliveryNoteNumber: input.deliveryNoteNumber,
        notes: input.notes,
        amount: sum(lines.map((row) => row.amount)).toString(),
        createdById: context.actor?.id,
        createdAt: context.now,
        lines: {
          create: lines.map(({ line, ordered, accepted, amount }, index) => ({
            lineNumber: index + 1,
            purchaseOrderLineId: ordered.id,
            deliveredQuantity: line.deliveredQuantity,
            rejectedQuantity: line.rejectedQuantity,
            acceptedQuantity: accepted.toString(),
            rejectReason: line.rejectReason,
            unitPrice: ordered.unitPrice,
            amount: amount.toString(),
          })),
        },
      },
      include: goodsReceiptInclude,
    });

    const movements: NewMovement[] = [];
    for (const row of receipt.lines) {
      const ordered = row.purchaseOrderLine;
      if (row.acceptedQuantity.isZero()) continue;
      await tx.purchaseOrderLine.update({
        where: { id: ordered.id },
        data: { receivedQuantity: { increment: row.acceptedQuantity } },
      });
      // 在庫と連動しない指示書のための材料は、届いたらそのまま製造に使う
      if (ordered.itemId && (order.productionOrder?.linksInventory ?? true)) {
        movements.push({
          type: "RECEIPT",
          itemId: ordered.itemId,
          warehouseId: warehouse.id,
          movedOn: input.receiptDate,
          quantity: row.acceptedQuantity,
          unitCost: row.unitPrice,
          reason: `${receipt.number} ${order.supplier.name}`,
          goodsReceiptLineId: row.id,
        });
      }
      if (ordered.operation) {
        await applyProgress(tx, context, ordered.operation.productionOrder.id, {
          operationId: ordered.operation.id,
          good: row.acceptedQuantity,
          defect: 0,
        });
        if (toDecimal(ordered.receivedQuantity).add(toDecimal(row.acceptedQuantity)).gte(toDecimal(ordered.quantity))) {
          await completeOutsourcedOperation(
            tx,
            context,
            ordered.operation.productionOrder.id,
            ordered.operation.id,
          );
        }
      }
    }
    await postMovements(tx, context, movements);

    const isCompleted = order.lines.every((ordered) => {
      const accepted = lines.find((row) => row.ordered.id === ordered.id)?.accepted ?? 0;
      return toDecimal(ordered.receivedQuantity).add(toDecimal(accepted)).gte(toDecimal(ordered.quantity));
    });
    await tx.purchaseOrder.update({
      where: { id: order.id },
      data: { status: isCompleted ? "COMPLETED" : "ORDERED", version: { increment: 1 } },
    });

    const label = `${receipt.number} ${order.supplier.name}`;
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "goodsReceipt",
      entityId: receipt.id,
      entityLabel: label,
      summary: `発注「${order.number}」の入荷「${label}」を登録しました`,
      changes: Object.fromEntries(
        receipt.lines.map((row) => [
          row.purchaseOrderLine.name,
          {
            before: "",
            after: `納品 ${row.deliveredQuantity}${row.purchaseOrderLine.unit} / 返品 ${row.rejectedQuantity}${row.purchaseOrderLine.unit}`,
          },
        ]),
      ),
    });
    const rejected = receipt.lines.filter((row) => !row.rejectedQuantity.isZero());
    if (rejected.length > 0 && order.createdById && order.createdById !== context.actor?.id) {
      await notify(tx, context, [order.createdById], {
        category: "PURCHASING",
        title: "入荷した品物に返品があります",
        body: `${label}: ${rejected.map((row) => `${row.purchaseOrderLine.name} ${formatDecimal(row.rejectedQuantity)}${row.purchaseOrderLine.unit}`).join("、")}`.slice(0, 500),
        href: `/goods-receipts/${receipt.id}`,
      });
    }
    return { id: receipt.id, number: receipt.number };
  });
}

/** 入荷の登録を取り消す。在庫は反対の入出庫で戻し、発注残を元に戻す */
export async function cancelGoodsReceipt(
  context: ServiceContext,
  target: { id: string; version: number },
  reason: string,
) {
  await db.$transaction(async (tx) => {
    const found = await tx.goodsReceipt.findUnique({ where: { id: target.id } });
    if (!found) throw new BusinessError("対象の入荷が見つかりません。");
    // 入荷の登録と同じく、発注 → 入荷の順にロックする
    const order = await loadOrderForUpdate(tx, found.purchaseOrderId);
    await lockRow(tx, "goods_receipts", target.id, target.version);
    const receipt = await tx.goodsReceipt.findUniqueOrThrow({
      where: { id: target.id },
      include: goodsReceiptInclude,
    });
    if (receipt.cancelledAt) throw new BusinessError("この入荷は、既に取り消しています。");
    const inspection = await tx.inspection.findFirst({
      where: { goodsReceiptLine: { goodsReceiptId: receipt.id }, status: { not: "CANCELLED" } },
    });
    if (inspection) {
      throw new BusinessError(`受入検査「${inspection.number}」を登録しているため、取り消せません。先に検査を取り消してください。`);
    }

    const returned = await tx.purchaseReturn.findFirst({ where: { goodsReceiptId: receipt.id, cancelledAt: null } });
    if (returned) {
      throw new BusinessError(`返品「${returned.number}」を登録しているため、取り消せません。先に返品を取り消してください。`);
    }

    for (const row of receipt.lines) {
      if (row.acceptedQuantity.isZero()) continue;
      await tx.purchaseOrderLine.update({
        where: { id: row.purchaseOrderLineId },
        data: { receivedQuantity: { decrement: row.acceptedQuantity } },
      });
      const { operation } = row.purchaseOrderLine;
      if (!operation) continue;
      const production = await loadProductionForUpdate(tx, operation.productionOrder.id);
      const current = production.operations.find((item) => item.id === operation.id)!;
      const isEmpty = current.goodQuantity.eq(row.acceptedQuantity);
      await applyProgress(tx, context, production.id, {
        operationId: operation.id,
        good: row.acceptedQuantity.neg(),
        // 外注工程の不良は完了したときに決めた数なので、完了を取り消すときは 0 に戻す
        defect: current.defectQuantity.neg(),
        status: isEmpty ? "PENDING" : "IN_PROGRESS",
      });
    }
    await reverseMovements(
      tx,
      context,
      { goodsReceiptLine: { goodsReceiptId: receipt.id } },
      { movedOn: businessToday(nowOf(context)), reason: `${receipt.number} の取消: ${reason}` },
    );
    await tx.goodsReceipt.update({
      where: { id: receipt.id },
      data: {
        cancelledAt: nowOf(context),
        cancelledById: context.actor?.id ?? null,
        cancelReason: reason,
        version: { increment: 1 },
      },
    });
    if (receipt.lines.some((row) => !row.acceptedQuantity.isZero())) {
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: "ORDERED", closeReason: "", version: { increment: 1 } },
      });
      // 完了した発注は、残りをもう一度待つ。打ち切った発注では、打ち切りも取り消したことを残す
      if (order.status === "COMPLETED") {
        await auditStatusChange(tx, context, {
          entityType: "purchaseOrder",
          entityId: order.id,
          label: order.number,
          summary: `入荷「${receipt.number}」の取消で、発注「${order.number}」を発注済に戻しました`,
          before: order.closeReason ? "打ち切り" : "完了",
          after: "発注済",
          details: {
            理由: `入荷「${receipt.number}」の取消: ${reason}`,
            ...(order.closeReason && { 取り消した打ち切りの理由: order.closeReason }),
          },
        });
      }
    }
    const label = `${receipt.number} ${receipt.supplier.name}`;
    await auditStatusChange(tx, context, {
      entityType: "goodsReceipt",
      entityId: receipt.id,
      label,
      summary: `入荷「${label}」を取り消しました`,
      before: "入荷済",
      after: "取消",
      details: { 取消理由: reason },
    });
  });
}
