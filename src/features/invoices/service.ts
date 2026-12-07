import "server-only";
import { postReceivables, reverseReceivables } from "@/features/invoices/ledger";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import type { CreateInvoicesInput } from "@/features/invoices/schema";
import { UNBILLED_SALE } from "@/features/sales/queries";
import type { CompanySetting, Prisma } from "@/generated/prisma/client";
import { businessToday, formatDate, formatYen, fromIsoDate } from "@/lib/format";
import { sum, summarizeTax } from "@/lib/money";
import { latestClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

/** 選んだ得意先の請求をまとめて作る。1 件でも作れなければ、すべて取りやめる */
export async function createInvoices(context: ServiceContext, input: CreateInvoicesInput) {
  return db.$transaction(
    async (tx) => {
      if (input.issueDate > businessToday(nowOf(context))) {
        const message = "今日までの日付を入力してください。";
        throw new BusinessError(message, { issueDate: message });
      }
      const targets = input.targets.toSorted((a, b) => (a.customerId < b.customerId ? -1 : 1));
      const created: { id: string; number: string }[] = [];
      for (const target of targets) created.push(await createInvoice(tx, context, { ...input, ...target }));
      return created;
    },
    { timeout: 60_000 },
  );
}

/** 請求書に印刷する振込先。登録していなければ空欄 */
const bankAccountOf = (company: CompanySetting) =>
  company.bankName &&
  [
    company.bankName,
    company.bankBranch,
    company.bankAccountType,
    company.bankAccountNumber,
    company.bankAccountHolder,
  ].join(" ");

/** 得意先、自社、明細の内容は請求に写して残し、あとでマスタを変えても発行した請求書が変わらないようにする */
async function createInvoice(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: { customerId: string; closingDate: string; issueDate: string; notes: string },
) {
  const { closingDate, issueDate } = input;
  await lockRow(tx, "customers", input.customerId);
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: input.customerId } });
  if (latestClosingDate(closingDate, customer.closingDay) !== closingDate) {
    throw new BusinessError(`${customer.name}の締日が変更されています。画面を再読み込みしてください。`);
  }
  if (issueDate < closingDate) {
    const message = `請求日は、締日(${closingDate.replaceAll("-", "/")})以降の日付を入力してください。`;
    throw new BusinessError(`${customer.name}: ${message}`, { issueDate: message });
  }
  const later = await tx.invoice.findFirst({
    where: { customerId: customer.id, cancelledAt: null, closingDate: { gte: fromIsoDate(closingDate) } },
  });
  if (later) {
    throw new BusinessError(
      `${customer.name}には、${formatDate(later.closingDate)}締めの請求「${later.number}」があります。`,
    );
  }
  const sales = await tx.sale.findMany({
    where: { ...UNBILLED_SALE, customerId: customer.id, salesDate: { lte: fromIsoDate(closingDate) } },
    include: { lines: { orderBy: { lineNumber: "asc" } }, shipment: { select: { number: true } } },
    orderBy: [{ salesDate: "asc" }, { number: "asc" }],
  });
  if (sales.length === 0) {
    throw new BusinessError(`${customer.name}には、請求していない売上がありません。画面を再読み込みしてください。`);
  }
  const tax = summarizeTax(
    sales.flatMap((sale) => sale.lines),
    customer.taxRounding,
  );
  if (tax.totalAmount.isNegative()) {
    throw new BusinessError(`${customer.name}は、返品や値引が売上を上回っています。次回の締日に繰り越してください。`);
  }
  const open = await tx.invoice.findMany({ where: { ...OPEN_INVOICE, customerId: customer.id } });

  const company = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });

  const row = await tx.invoice.create({
    data: {
      number: await nextDocumentNumber(tx, "IV", issueDate),
      customerId: customer.id,
      closingDate: fromIsoDate(closingDate),
      issueDate: fromIsoDate(issueDate),
      dueDate: fromIsoDate(paymentDueDate(closingDate, customer)),
      customerName: customer.name,
      customerPostalCode: customer.postalCode,
      customerAddress: customer.address,
      issuerName: company.name,
      issuerPostalCode: company.postalCode,
      issuerAddress: company.address,
      issuerPhone: company.phone,
      issuerFax: company.fax,
      issuerRegistrationNumber: company.invoiceRegistrationNumber,
      bankAccount: bankAccountOf(company),
      taxRounding: customer.taxRounding,
      subtotal: tax.subtotal.toString(),
      taxAmount: tax.taxAmount.toString(),
      totalAmount: tax.totalAmount.toString(),
      carriedOver: sum(open.map((invoice) => invoice.totalAmount.sub(invoice.paidAmount))).toString(),
      notes: input.notes,
      createdById: context.actor?.id ?? null,
      createdAt: context.now,
      lines: {
        create: sales
          .flatMap((sale) => sale.lines.map((line) => ({ sale, line })))
          .map(({ sale, line }, index) => ({
            lineNumber: index + 1,
            saleLineId: line.id,
            saleType: sale.type,
            salesDate: sale.salesDate,
            shipmentNumber: sale.shipment.number,
            name: line.name,
            specification: line.specification,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: line.unitPrice,
            amount: line.amount,
            taxRate: line.taxRate,
          })),
      },
      taxes: {
        create: tax.taxes.map((item) => ({
          taxRate: item.taxRate,
          taxableAmount: item.taxableAmount.toString(),
          taxAmount: item.taxAmount.toString(),
        })),
      },
      sales: { create: sales.map((sale) => ({ saleId: sale.id })) },
    },
  });
  await postReceivables(tx, context, [
    {
      customerId: customer.id,
      type: "INVOICE",
      entryDate: row.closingDate,
      amount: row.totalAmount.toString(),
      invoiceId: row.id,
    },
  ]);
  const label = `${row.number} ${customer.name}`;
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "invoice",
    entityId: row.id,
    entityLabel: label,
    summary: `請求「${label}」を作成しました`,
    changes: {
      締日: { before: "", after: closingDate },
      支払期限: { before: "", after: formatDate(row.dueDate) },
      "請求額(税込)": { before: "", after: formatYen(row.totalAmount) },
      売上の件数: { before: "", after: `${sales.length}件` },
    },
  });
  return { id: row.id, number: row.number };
}

/** 請求を取り消す。含まれていた売上は未請求に戻り、作り直せる */
export async function cancelInvoice(
  context: ServiceContext,
  target: { id: string; version: number },
  reason: string,
) {
  await db.$transaction(async (tx) => {
    const found = await tx.invoice.findUnique({ where: { id: target.id } });
    if (!found) throw new BusinessError("対象の請求が見つかりません。");
    await lockRow(tx, "customers", found.customerId);
    await lockRow(tx, "invoices", target.id, target.version);
    const row = await tx.invoice.findUniqueOrThrow({ where: { id: target.id }, include: { customer: true } });
    if (row.cancelledAt) throw new BusinessError("この請求は、既に取り消しています。");
    if (!row.paidAmount.isZero()) {
      throw new BusinessError("入金を消し込んでいるため、取り消せません。先に入金を取り消してください。");
    }
    const later = await tx.invoice.findFirst({
      where: { customerId: row.customerId, cancelledAt: null, closingDate: { gt: row.closingDate } },
      orderBy: { closingDate: "desc" },
    });
    if (later) {
      throw new BusinessError(`この請求より新しい請求「${later.number}」があります。新しいものから順に取り消してください。`);
    }
    await tx.invoiceSale.updateMany({ where: { invoiceId: row.id }, data: { isActive: false } });
    await tx.invoice.update({
      where: { id: row.id },
      data: {
        cancelledAt: nowOf(context),
        cancelledById: context.actor?.id ?? null,
        cancelReason: reason,
        version: { increment: 1 },
      },
    });
    await reverseReceivables(tx, context, { invoiceId: row.id });
    const label = `${row.number} ${row.customer.name}`;
    await auditStatusChange(tx, context, {
      entityType: "invoice",
      entityId: row.id,
      label,
      summary: `請求「${label}」を取り消しました`,
      before: "発行済",
      after: "取消",
      details: { 取消理由: reason },
    });
  });
}
