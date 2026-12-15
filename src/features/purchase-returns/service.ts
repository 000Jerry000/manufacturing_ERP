import "server-only";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { purchaseReturnInclude, returnableInclude, returnableQuantityOf } from "@/features/purchase-returns/queries";
import { type PurchaseReturnInput, RETURN_HANDLING_LABELS } from "@/features/purchase-returns/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { type Decimal, lineAmount, sum, toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { postMovements, reverseMovements } from "@/server/stock";

/**
 * 受け入れたあとの、仕入先への返品。在庫から出し、代替品を受け取る場合は発注残に戻す。
 * 入荷の登録と同じく、発注 → 入荷 → 在庫の順にロックする。
 */

async function loadReceiptForUpdate(tx: Prisma.TransactionClient, id: string, version?: number) {
  const found = await tx.goodsReceipt.findUnique({ where: { id } });
  if (!found) throw new BusinessError("対象の入荷が見つかりません。");
  await lockRow(tx, "purchase_orders", found.purchaseOrderId);
  await lockRow(tx, "goods_receipts", found.id, version);
  return tx.goodsReceipt.findUniqueOrThrow({
    where: { id },
    include: {
      supplier: { select: { name: true } },
      purchaseOrder: { include: { productionOrder: { select: { linksInventory: true } } } },
      lines: { include: { ...returnableInclude, purchaseOrderLine: true } },
    },
  });
}

/** 返品できる数が変わったことを、開いたままの画面から登録するときに確かめられるようにする */
const touchReceipt = (tx: Prisma.TransactionClient, id: string) =>
  tx.goodsReceipt.update({ where: { id }, data: { version: { increment: 1 } } });

/** 発注残が変わったあとの、発注の状態をそろえる */
async function refreshOrderStatus(tx: Prisma.TransactionClient, purchaseOrderId: string) {
  const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: purchaseOrderId }, include: { lines: true } });
  // 残りを打ち切った発注は、入荷が残っていても完了のままにする
  const isCompleted = !!order.closeReason || order.lines.every((line) => line.receivedQuantity.gte(line.quantity));
  await tx.purchaseOrder.update({
    where: { id: order.id },
    data: { status: isCompleted ? "COMPLETED" : "ORDERED", version: { increment: 1 } },
  });
}

export async function createPurchaseReturn(context: ServiceContext, input: PurchaseReturnInput) {
  return db.$transaction(async (tx) => {
    const receipt = await loadReceiptForUpdate(tx, input.goodsReceiptId, input.receiptVersion);
    if (receipt.cancelledAt) throw new BusinessError("取り消した入荷の品物は返品できません。");
    const dateError =
      input.returnDate > businessToday(nowOf(context))
        ? "今日までの日付を入力してください。"
        : input.returnDate < toIsoDate(receipt.receiptDate)
          ? "入荷日以降の日付を入力してください。"
          : null;
    if (dateError) throw new BusinessError(dateError, { returnDate: dateError });
    const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!warehouse) {
      const message = "倉庫を選択してください。";
      throw new BusinessError(message, { warehouseId: message });
    }
    const isReplacement = input.handling === "REPLACE";
    // 打ち切った発注を再開すると、打ち切った分まで発注残に戻ってしまう
    if (isReplacement && receipt.purchaseOrder.closeReason) {
      const message = "残りの入荷を打ち切った発注では、代替品を受け取れません。必要な場合は、新しく発注してください。";
      throw new BusinessError(message, { handling: message });
    }

    const seen = new Set<string>();
    const lines = input.lines.flatMap((line, index) => {
      if (line.quantity === "0") return [];
      const received = receipt.lines.find((row) => row.id === line.goodsReceiptLineId);
      if (!received || seen.has(received.id)) {
        throw new BusinessError("入荷の明細が変更されています。画面を再読み込みしてください。");
      }
      seen.add(received.id);
      const { purchaseOrderLine: ordered } = received;
      const fail = (message: string) => {
        throw new BusinessError(`${ordered.name}: ${message}。`, { [`lines.${index}.quantity`]: message });
      };
      if (!ordered.itemId) fail("在庫として管理していない品物は返品できません");
      if (!fitsUnit(line.quantity, ordered.unit)) fail(`${ordered.unit}単位の整数で入力してください`);
      const returnable = returnableQuantityOf(received);
      if (toDecimal(line.quantity).gt(returnable)) {
        fail(`返品できる数(${formatDecimal(returnable)}${ordered.unit})を超えています`);
      }
      return [{ received, ordered, quantity: line.quantity, amount: lineAmount(line.quantity, received.unitPrice) }];
    });
    return recordReturn(tx, context, receipt, {
      warehouseId: warehouse.id,
      returnDate: input.returnDate,
      reason: input.reason,
      isReplacement,
      notes: input.notes,
      lines,
    });
  });
}

type LoadedReceipt = Awaited<ReturnType<typeof loadReceiptForUpdate>>;
type ReturnLine = {
  received: LoadedReceipt["lines"][number];
  ordered: LoadedReceipt["lines"][number]["purchaseOrderLine"];
  quantity: string;
  amount: Decimal;
};

/** 返品を記録し、在庫から出す。代替品を受け取る場合は発注残に戻す。入力の確認は呼び出し元で行う */
async function recordReturn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  receipt: LoadedReceipt,
  input: {
    warehouseId: string;
    returnDate: string;
    reason: string;
    isReplacement: boolean;
    notes: string;
    lines: ReturnLine[];
    inspectionId?: string;
  },
) {
  const { isReplacement, lines } = input;
  const document = await tx.purchaseReturn.create({
    data: {
      number: await nextDocumentNumber(tx, "RT", input.returnDate),
      goodsReceiptId: receipt.id,
      supplierId: receipt.supplierId,
      warehouseId: input.warehouseId,
      inspectionId: input.inspectionId,
      returnDate: fromIsoDate(input.returnDate),
      reason: input.reason,
      isReplacement,
      amount: sum(lines.map((row) => row.amount)).toString(),
      notes: input.notes,
      createdById: context.actor?.id,
      createdAt: context.now,
      lines: {
        create: lines.map((row, index) => ({
          lineNumber: index + 1,
          goodsReceiptLineId: row.received.id,
          quantity: row.quantity,
          unitPrice: row.received.unitPrice,
          amount: row.amount.toString(),
        })),
      },
    },
    include: purchaseReturnInclude,
  });
  const label = `${document.number} ${receipt.supplier.name}`;
  // 在庫に入れなかった入荷の品物は、在庫からも出さない
  const isStocked = receipt.purchaseOrder.productionOrder?.linksInventory ?? true;
  await postMovements(
    tx,
    context,
    (isStocked ? document.lines : []).map((line) => ({
      type: "PURCHASE_RETURN",
      itemId: line.goodsReceiptLine.purchaseOrderLine.itemId!,
      warehouseId: input.warehouseId,
      movedOn: input.returnDate,
      quantity: line.quantity.neg(),
      unitCost: line.unitPrice,
      reason: label,
      purchaseReturnLineId: line.id,
    })),
  );
  if (isReplacement) {
    for (const row of lines) {
      await tx.purchaseOrderLine.update({
        where: { id: row.ordered.id },
        data: { receivedQuantity: { decrement: row.quantity } },
      });
    }
    await refreshOrderStatus(tx, receipt.purchaseOrderId);
  }
  await touchReceipt(tx, receipt.id);

  const summaryOf = (row: (typeof lines)[number]) =>
    `${row.ordered.name} ${formatDecimal(row.quantity)}${row.ordered.unit}`;
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "purchaseReturn",
    entityId: document.id,
    entityLabel: label,
    summary: `入荷「${receipt.number}」の品物を返品しました(${label})`,
    changes: {
      返品の理由: { before: "", after: input.reason },
      返品後の扱い: { before: "", after: RETURN_HANDLING_LABELS[isReplacement ? "REPLACE" : "REFUND"] },
      明細: { before: "", after: lines.map(summaryOf).join("、") },
    },
  });
  const { createdById } = receipt.purchaseOrder;
  if (createdById && createdById !== context.actor?.id) {
    await notify(tx, context, [createdById], {
      category: "PURCHASING",
      title: "仕入先へ返品しました",
      body: `${label}: ${lines.map(summaryOf).join("、")}(${input.reason})`.slice(0, 500),
      href: `/goods-receipts/returns/${document.id}`,
    });
  }
  return { id: document.id, number: document.number };
}

/**
 * 受入検査で不合格にした品物を、検査の承認と同時に仕入先へ返品する。
 * 呼び出し元で、発注と入荷をロックしておく(発注 → 入荷 → 在庫の順)。
 */
export async function returnRejectedGoods(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  inspection: { id: string; number: string; goodsReceiptLineId: string; warehouseId: string; disposition: "RETURN_REPLACE" | "RETURN_REFUND" },
  quantity: Decimal,
) {
  const line = await tx.goodsReceiptLine.findUniqueOrThrow({ where: { id: inspection.goodsReceiptLineId } });
  const receipt = await loadReceiptForUpdate(tx, line.goodsReceiptId);
  const received = receipt.lines.find((row) => row.id === line.id)!;
  const isReplacement = inspection.disposition === "RETURN_REPLACE";
  if (isReplacement && receipt.purchaseOrder.closeReason) {
    throw new BusinessError(
      "残りの入荷を打ち切った発注では、代替品を受け取れません。不合格品の扱いを「代金を引いてもらう」に変更してください。",
    );
  }
  const today = businessToday(nowOf(context));
  return recordReturn(tx, context, receipt, {
    warehouseId: inspection.warehouseId,
    returnDate: today < toIsoDate(receipt.receiptDate) ? toIsoDate(receipt.receiptDate) : today,
    reason: `受入検査「${inspection.number}」で不合格`,
    isReplacement,
    notes: "",
    inspectionId: inspection.id,
    lines: [
      {
        received,
        ordered: received.purchaseOrderLine,
        quantity: quantity.toString(),
        amount: lineAmount(quantity.toString(), received.unitPrice),
      },
    ],
  });
}

/** 返品を取り消す。在庫を元に戻し、代替品を待っていた場合は発注残からも除く */
export async function cancelPurchaseReturn(
  context: ServiceContext,
  target: { id: string; version: number },
  reason: string,
) {
  await db.$transaction(async (tx) => {
    const found = await tx.purchaseReturn.findUnique({ where: { id: target.id }, include: { inspection: true } });
    if (!found) throw new BusinessError("対象の返品が見つかりません。");
    if (found.inspection) {
      throw new BusinessError(
        `受入検査「${found.inspection.number}」の承認で作った返品です。取り消す場合は、検査を取り消してください。`,
      );
    }
    await cancelReturnIn(tx, context, target, reason);
  });
}

/** 受入検査の取消と同時に、その検査から作った返品を取り消す */
export async function cancelInspectionReturn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  inspectionId: string,
  reason: string,
) {
  const found = await tx.purchaseReturn.findUnique({ where: { inspectionId } });
  if (found && !found.cancelledAt) await cancelReturnIn(tx, context, found, reason);
}

async function cancelReturnIn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  target: { id: string; version: number },
  reason: string,
) {
  const found = await tx.purchaseReturn.findUniqueOrThrow({ where: { id: target.id } });
  const receipt = await loadReceiptForUpdate(tx, found.goodsReceiptId);
  await lockRow(tx, "purchase_returns", target.id, target.version);
  const document = await tx.purchaseReturn.findUniqueOrThrow({
    where: { id: target.id },
    include: purchaseReturnInclude,
  });
  if (document.cancelledAt) throw new BusinessError("この返品は、既に取り消しています。");

  if (document.isReplacement) {
    for (const line of document.lines) {
      const ordered = line.goodsReceiptLine.purchaseOrderLine;
      const { count } = await tx.purchaseOrderLine.updateMany({
        where: {
          id: ordered.id,
          receivedQuantity: { lte: toDecimal(ordered.quantity).sub(toDecimal(line.quantity)).toString() },
        },
        data: { receivedQuantity: { increment: line.quantity } },
      });
      if (count === 0) {
        throw new BusinessError(`「${ordered.name}」の代替品を受け入れているため、返品を取り消せません。`);
      }
    }
    await refreshOrderStatus(tx, receipt.purchaseOrderId);
  }
  await touchReceipt(tx, receipt.id);
  await reverseMovements(
    tx,
    context,
    { purchaseReturnLine: { purchaseReturnId: document.id } },
    { movedOn: businessToday(nowOf(context)), reason: `${document.number} の取消: ${reason}` },
  );
  await tx.purchaseReturn.update({
    where: { id: document.id },
    data: {
      cancelledAt: nowOf(context),
      cancelledById: context.actor?.id ?? null,
      cancelReason: reason,
      version: { increment: 1 },
    },
  });
  const label = `${document.number} ${document.supplier.name}`;
  await auditStatusChange(tx, context, {
    entityType: "purchaseReturn",
    entityId: document.id,
    label,
    summary: `返品「${label}」を取り消しました`,
    before: "返品済",
    after: "取消",
    details: { 取消理由: reason },
  });
}
