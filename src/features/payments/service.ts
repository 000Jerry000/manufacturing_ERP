import "server-only";
import { postReceivables, reverseReceivables } from "@/features/invoices/ledger";
import { type PaymentDetail, paymentInclude, unappliedOf } from "@/features/payments/queries";
import { type AllocatePaymentInput, PAYMENT_METHOD_LABELS, type PaymentInput } from "@/features/payments/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatYen, fromIsoDate } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { assertOpenPeriod } from "@/server/closing";

type Target = { id: string; version: number };
type Allocation = { invoiceId: string; amount: string };

const labelOf = (row: Pick<PaymentDetail, "number" | "customer">) => `${row.number} ${row.customer.name}`;

/** 請求に割り当て、請求の入金済額を増やす。得意先の行をロックしてから呼ぶこと */
async function allocate(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  payment: { id: string; customerId: string },
  allocations: Allocation[],
) {
  const invoices = await tx.invoice.findMany({ where: { id: { in: allocations.map((row) => row.invoiceId) } } });
  const numbers: Record<string, string> = {};
  for (const [index, { invoiceId, amount }] of allocations.entries()) {
    if (amount === "0") continue;
    const invoice = invoices.find((row) => row.id === invoiceId);
    if (!invoice || invoice.customerId !== payment.customerId || invoice.cancelledAt || numbers[invoice.number]) {
      throw new BusinessError("請求の内容が変更されています。画面を再読み込みしてください。");
    }
    const outstanding = invoice.totalAmount.sub(invoice.paidAmount);
    if (toDecimal(amount).gt(toDecimal(outstanding))) {
      const message = `未入金額(${formatYen(outstanding)})を超えています`;
      throw new BusinessError(`請求「${invoice.number}」: ${message}。`, { [`allocations.${index}.amount`]: message });
    }
    await tx.paymentAllocation.create({
      data: {
        paymentId: payment.id,
        invoiceId,
        amount,
        createdById: context.actor?.id ?? null,
        createdAt: context.now,
      },
    });
    await tx.invoice.update({
      where: { id: invoiceId },
      data: { paidAmount: { increment: amount }, version: { increment: 1 } },
    });
    numbers[invoice.number] = amount;
  }
  return Object.fromEntries(
    Object.entries(numbers).map(([number, amount]) => [`消込 ${number}`, { before: "", after: formatYen(amount) }]),
  );
}

export async function createPayment(context: ServiceContext, input: PaymentInput) {
  return db.$transaction(async (tx) => {
    if (input.receivedOn > businessToday(nowOf(context))) {
      const message = "今日までの日付を入力してください。";
      throw new BusinessError(message, { receivedOn: message });
    }
    await lockRow(tx, "customers", input.customerId);
    await assertOpenPeriod(tx, [input.receivedOn], "入金");
    const { allocations, receivedOn, ...fields } = input;
    const row = await tx.payment.create({
      data: {
        ...fields,
        number: await nextDocumentNumber(tx, "RC", receivedOn),
        receivedOn: fromIsoDate(receivedOn),
        allocatedAmount: sum(allocations.map((item) => item.amount)).toString(),
        createdById: context.actor?.id ?? null,
        createdAt: context.now,
      },
      include: paymentInclude,
    });
    const changes = await allocate(tx, context, row, allocations);
    const entry = { customerId: row.customerId, entryDate: row.receivedOn, paymentId: row.id };
    await postReceivables(tx, context, [
      { ...entry, type: "PAYMENT", amount: row.amount.neg().toString() },
      { ...entry, type: "FEE", amount: row.feeAmount.neg().toString() },
    ]);
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "payment",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `入金「${labelOf(row)}」を登録しました`,
      changes: {
        入金方法: { before: "", after: PAYMENT_METHOD_LABELS[row.method] },
        入金額: { before: "", after: formatYen(row.amount) },
        ...(!row.feeAmount.isZero() && { 振込手数料: { before: "", after: formatYen(row.feeAmount) } }),
        ...changes,
      },
    });
    return { id: row.id, number: row.number };
  });
}

async function loadForUpdate(tx: Prisma.TransactionClient, target: Target) {
  const found = await tx.payment.findUnique({ where: { id: target.id } });
  if (!found) throw new BusinessError("対象の入金が見つかりません。");
  await lockRow(tx, "customers", found.customerId);
  await lockRow(tx, "payments", target.id, target.version);
  const row = await tx.payment.findUniqueOrThrow({ where: { id: target.id }, include: paymentInclude });
  if (row.cancelledAt) throw new BusinessError("この入金は、既に取り消しています。");
  return row;
}

export async function allocatePayment(context: ServiceContext, { allocations, ...target }: AllocatePaymentInput) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    const total = sum(allocations.map((item) => item.amount));
    if (total.gt(unappliedOf(row))) {
      const message = `消込額の合計が、未消込の金額(${formatYen(unappliedOf(row))})を超えています`;
      throw new BusinessError(`${message}。`, { allocations: message });
    }
    const changes = await allocate(tx, context, row, allocations);
    await tx.payment.update({
      where: { id: row.id },
      data: { allocatedAmount: { increment: total.toString() }, version: { increment: 1 } },
    });
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "payment",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `入金「${labelOf(row)}」を請求に消し込みました`,
      changes,
    });
  });
}

/** 入金を取り消す。消し込んだ請求は未入金に戻り、売掛金も元に戻る */
export async function cancelPayment(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    await assertOpenPeriod(tx, [row.receivedOn], "入金の取消");
    for (const { invoiceId, amount } of row.allocations) {
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { paidAmount: { decrement: amount }, version: { increment: 1 } },
      });
    }
    await tx.payment.update({
      where: { id: row.id },
      data: {
        cancelledAt: nowOf(context),
        cancelledById: context.actor?.id ?? null,
        cancelReason: reason,
        version: { increment: 1 },
      },
    });
    await reverseReceivables(tx, context, { paymentId: row.id });
    await auditStatusChange(tx, context, {
      entityType: "payment",
      entityId: row.id,
      label: labelOf(row),
      summary: `入金「${labelOf(row)}」を取り消しました`,
      before: "入金済",
      after: "取消",
      details: { 取消理由: reason },
    });
  });
}
