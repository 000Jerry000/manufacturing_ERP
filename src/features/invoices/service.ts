import "server-only";
import { postReceivables, reverseReceivables } from "@/features/invoices/ledger";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import { type CreateInvoicesInput, type IndividualInvoiceInput, billingLabel } from "@/features/invoices/schema";
import { UNBILLED_SALE } from "@/features/sales/queries";
import type { CompanySetting, Customer, Prisma } from "@/generated/prisma/client";
import type { BillingType } from "@/generated/prisma/enums";
import { businessToday, formatDate, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { sum, summarizeTax } from "@/lib/money";
import { latestClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { assertOpenPeriod } from "@/server/closing";

/** 先の日付の請求書は作らない */
function assertIssued(context: ServiceContext, issueDate: string) {
  if (issueDate <= businessToday(nowOf(context))) return;
  const message = "今日までの日付を入力してください。";
  throw new BusinessError(message, { issueDate: message });
}

/** 締日が来た得意先の請求をまとめて作る。1 件でも作れなければ、すべて取りやめる */
export async function createInvoices(context: ServiceContext, input: CreateInvoicesInput) {
  return db.$transaction(
    async (tx) => {
      assertIssued(context, input.issueDate);
      const targets = input.targets.toSorted((a, b) => (a.customerId < b.customerId ? -1 : 1));
      const created: { id: string; number: string }[] = [];
      for (const target of targets) created.push(await createClosingInvoice(tx, context, { ...input, ...target }));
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

async function lockCustomer(tx: Prisma.TransactionClient, customerId: string) {
  await lockRow(tx, "customers", customerId);
  return tx.customer.findUniqueOrThrow({ where: { id: customerId } });
}

const billedSaleInclude = {
  lines: { orderBy: { lineNumber: "asc" } },
  shipment: { select: { number: true } },
} satisfies Prisma.SaleInclude;

type BilledSale = Prisma.SaleGetPayload<{ include: typeof billedSaleInclude }>;

/** 請求の対象にする売上。得意先の行をロックしてから呼ぶこと */
const unbilledSales = (tx: Prisma.TransactionClient, customerId: string, where: Prisma.SaleWhereInput) =>
  tx.sale.findMany({
    where: { ...UNBILLED_SALE, ...where, customerId },
    include: billedSaleInclude,
    orderBy: [{ salesDate: "asc" }, { number: "asc" }],
  });

/** 締日までの売上を、得意先ごとに 1 つの請求にまとめる */
async function createClosingInvoice(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: { customerId: string; closingDate: string; issueDate: string; notes: string },
) {
  const { closingDate, issueDate, notes } = input;
  const customer = await lockCustomer(tx, input.customerId);
  if (latestClosingDate(closingDate, customer.closingDay) !== closingDate) {
    throw new BusinessError(`${customer.name}の締日が変更されています。画面を再読み込みしてください。`);
  }
  if (issueDate < closingDate) {
    const message = `請求日は、締日(${closingDate.replaceAll("-", "/")})以降の日付を入力してください。`;
    throw new BusinessError(`${customer.name}: ${message}`, { issueDate: message });
  }
  const closed = { customerId: customer.id, billingType: "CLOSING", cancelledAt: null } as const;
  const later = await tx.invoice.findFirst({ where: { ...closed, closingDate: { gte: fromIsoDate(closingDate) } } });
  if (later) {
    throw new BusinessError(
      `${customer.name}には、${formatDate(later.closingDate)}締めの請求「${later.number}」があります。`,
    );
  }
  const sales = await unbilledSales(tx, customer.id, { salesDate: { lte: fromIsoDate(closingDate) } });
  if (sales.length === 0) {
    throw new BusinessError(`${customer.name}には、請求していない売上がありません。画面を再読み込みしてください。`);
  }
  // 都度請求は、請求書ごとに支払いを受けるため、前回までの未入金に含めない
  const open = await tx.invoice.findMany({ where: { ...OPEN_INVOICE, ...closed } });
  // 締日より後の請求はないことを確かめたので、最も新しい締め請求が前回の請求になる
  const previous = await tx.invoice.findFirst({ where: closed, orderBy: { closingDate: "desc" } });
  return issueInvoice(tx, context, {
    customer,
    sales,
    billingType: "CLOSING",
    closingDate,
    issueDate,
    dueDate: paymentDueDate(closingDate, customer),
    carriedOver: sum(open.map((invoice) => invoice.totalAmount.sub(invoice.paidAmount))).toString(),
    previousBilled: previous ? previous.carriedOver.add(previous.totalAmount).toString() : "0",
    notes,
    negative: `${customer.name}は、返品や値引が売上を上回っています。次回の締日に繰り越してください。`,
  });
}

/** 選んだ売上だけを、締日を待たずに請求する */
export async function createIndividualInvoice(context: ServiceContext, input: IndividualInvoiceInput) {
  return db.$transaction(async (tx) => {
    const { issueDate, dueDate, notes } = input;
    assertIssued(context, issueDate);
    const customer = await lockCustomer(tx, input.customerId);
    const saleIds = [...new Set(input.saleIds)];
    const sales = await unbilledSales(tx, customer.id, { id: { in: saleIds } });
    if (sales.length !== saleIds.length) {
      throw new BusinessError("選んだ売上に、請求済か取消済のものがあります。画面を再読み込みしてください。");
    }
    if (sales.some((sale) => toIsoDate(sale.salesDate) > issueDate)) {
      const message = "選んだ売上の計上日以降の日付を入力してください。";
      throw new BusinessError(message, { issueDate: message });
    }
    return issueInvoice(tx, context, {
      customer,
      sales,
      billingType: "INDIVIDUAL",
      closingDate: issueDate,
      issueDate,
      dueDate,
      carriedOver: "0",
      previousBilled: "0",
      notes,
      negative: "返品や値引が売上を上回っています。元の売上も一緒に選んでください。",
    });
  });
}

type InvoiceDraft = {
  customer: Customer;
  sales: BilledSale[];
  billingType: BillingType;
  closingDate: string;
  issueDate: string;
  dueDate: string;
  carriedOver: string;
  previousBilled: string;
  notes: string;
  /** 合計が負になる場合のメッセージ */
  negative: string;
};

/**
 * 売上を請求にして、売掛金に計上する。
 * 得意先、自社、明細の内容は請求に写して残し、あとでマスタを変えても発行した請求書が変わらないようにする。
 */
async function issueInvoice(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  { customer, sales, negative, ...draft }: InvoiceDraft,
) {
  const tax = summarizeTax(
    sales.flatMap((sale) => sale.lines),
    customer.taxRounding,
  );
  if (tax.totalAmount.isNegative()) throw new BusinessError(negative);
  await assertOpenPeriod(tx, [draft.issueDate], "請求");
  const company = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  const row = await tx.invoice.create({
    data: {
      number: await nextDocumentNumber(tx, "IV", draft.issueDate),
      customerId: customer.id,
      billingType: draft.billingType,
      closingDate: fromIsoDate(draft.closingDate),
      issueDate: fromIsoDate(draft.issueDate),
      dueDate: fromIsoDate(draft.dueDate),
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
      carriedOver: draft.carriedOver,
      previousBilled: draft.previousBilled,
      notes: draft.notes,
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
            shipmentNumber: sale.shipment?.number ?? "",
            name: line.name,
            specification: line.specification,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: line.unitPrice,
            discountRate: line.discountRate,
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
      請求の種類: { before: "", after: billingLabel(row) },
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
    await assertOpenPeriod(tx, [row.issueDate], "請求の取消");
    if (!row.paidAmount.isZero()) {
      throw new BusinessError("入金を消し込んでいるため、取り消せません。先に入金を取り消してください。");
    }
    // 新しい締め請求には、前回までの未入金としてこの請求を載せている。都度請求は載せないため、いつでも取り消せる
    const later =
      row.billingType === "CLOSING" &&
      (await tx.invoice.findFirst({
        where: {
          customerId: row.customerId,
          billingType: "CLOSING",
          cancelledAt: null,
          closingDate: { gt: row.closingDate },
        },
        orderBy: { closingDate: "desc" },
      }));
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
