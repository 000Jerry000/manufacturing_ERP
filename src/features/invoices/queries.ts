import "server-only";
import type { InvoiceListParams, InvoiceStatus } from "@/features/invoices/schema";
import { UNBILLED_SALE } from "@/features/sales/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { type Decimal, type TaxSummary, sum, summarizeTax, toDecimal } from "@/lib/money";
import { latestClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で invoices.view を確認してから使うこと */

const listInclude = { customer: { select: { id: true, code: true, name: true } } } satisfies Prisma.InvoiceInclude;

const invoiceInclude = {
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  taxes: { orderBy: { taxRate: "desc" } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: { saleLine: { select: { sale: { select: { id: true, number: true, shipmentId: true } } } } },
  },
  allocations: {
    orderBy: { id: "asc" },
    include: { payment: { select: { id: true, number: true, receivedOn: true, method: true, cancelledAt: true } } },
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof listInclude }>;
export type InvoiceDetail = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

/** 発行したときに計算した、税率ごとの消費税 */
export const invoiceTaxOf = (invoice: InvoiceDetail): TaxSummary => ({
  subtotal: toDecimal(invoice.subtotal),
  taxes: invoice.taxes.map((row) => ({
    taxRate: row.taxRate,
    taxableAmount: toDecimal(row.taxableAmount),
    taxAmount: toDecimal(row.taxAmount),
  })),
  taxAmount: toDecimal(invoice.taxAmount),
  totalAmount: toDecimal(invoice.totalAmount),
});

/**
 * 締めの請求書に載せる繰越の内訳。どれも請求を作成した時点の値で、あとから変わらない。
 * 御入金額は、前回請求額から繰越(作成した時点の未入金)を引いて求める。
 */
export const closingBalanceOf = (
  invoice: Pick<InvoiceDetail, "previousBilled" | "carriedOver" | "subtotal" | "taxAmount" | "totalAmount">,
) => {
  const previousBilled = toDecimal(invoice.previousBilled);
  const carriedOver = toDecimal(invoice.carriedOver);
  return {
    previousBilled,
    received: previousBilled.sub(carriedOver),
    carriedOver,
    subtotal: toDecimal(invoice.subtotal),
    taxAmount: toDecimal(invoice.taxAmount),
    /** 今回御請求額。繰越を含めた、支払っていただく合計 */
    billed: carriedOver.add(toDecimal(invoice.totalAmount)),
  };
};

export function invoiceStatusOf(
  row: Pick<InvoiceRow, "cancelledAt" | "paidAmount" | "totalAmount" | "dueDate">,
  today: string,
): InvoiceStatus {
  if (row.cancelledAt) return "CANCELLED";
  if (row.paidAmount.gte(row.totalAmount)) return "PAID";
  if (toIsoDate(row.dueDate) < today) return "OVERDUE";
  return row.paidAmount.isZero() ? "UNPAID" : "PARTIAL";
}

/** 入金が残っている請求 */
export const OPEN_INVOICE = {
  cancelledAt: null,
  paidAmount: { lt: db.invoice.fields.totalAmount },
} satisfies Prisma.InvoiceWhereInput;

function statusWhere(status: InvoiceListParams["status"]): Prisma.InvoiceWhereInput {
  const today = fromIsoDate(businessToday());
  switch (status) {
    case "ALL":
      return {};
    case "OPEN":
      return OPEN_INVOICE;
    case "CANCELLED":
      return { cancelledAt: { not: null } };
    case "PAID":
      return { cancelledAt: null, paidAmount: { gte: db.invoice.fields.totalAmount } };
    case "OVERDUE":
      return { ...OPEN_INVOICE, dueDate: { lt: today } };
    case "UNPAID":
      return { AND: [OPEN_INVOICE, { paidAmount: 0 }], dueDate: { gte: today } };
    case "PARTIAL":
      return { AND: [OPEN_INVOICE, { paidAmount: { gt: 0 } }], dueDate: { gte: today } };
  }
}

function whereOf({ q, status, type, from, to }: InvoiceListParams): Prisma.InvoiceWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    AND: [
      q
        ? {
            OR: [
              { number: { contains: halfWidth, mode: "insensitive" } },
              { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
              { customer: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {},
      statusWhere(status),
      type === "ALL" ? {} : { billingType: type },
      { closingDate: dateRange(from, to) },
    ],
  };
}

const orderOf = ({ sort, dir }: InvoiceListParams): Prisma.InvoiceOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listInvoices(params: InvoiceListParams) {
  const where = whereOf(params);
  const [total, rows, totals] = await Promise.all([
    db.invoice.count({ where }),
    db.invoice.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
    // 取り消した請求は、合計に含めない
    db.invoice.aggregate({ where: { AND: [where, { cancelledAt: null }] }, _sum: { totalAmount: true, paidAmount: true } }),
  ]);
  const billed = sum([totals._sum.totalAmount ?? 0]);
  return { total, rows, billed, outstanding: billed.sub(sum([totals._sum.paidAmount ?? 0])) };
}

export async function listInvoicesForExport(params: InvoiceListParams) {
  return db.invoice.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getInvoice(id: string) {
  return db.invoice.findUnique({ where: { id }, include: invoiceInclude });
}

const billingInclude = {
  sales: { where: UNBILLED_SALE, include: { lines: true } },
  invoices: { where: { cancelledAt: null, billingType: "CLOSING" }, orderBy: { closingDate: "desc" }, take: 1 },
} satisfies Prisma.CustomerInclude;

export type BillingTarget = {
  customerId: string;
  code: string;
  name: string;
  closingDate: string;
  dueDate: string;
  saleCount: number;
  subtotal: Decimal;
  taxAmount: Decimal;
  totalAmount: Decimal;
  /** 返品や値引が売上を上回り、次回に繰り越す */
  isNegative: boolean;
};

/** baseDate までに締日が来ていて、まだ請求していない売上がある得意先 */
export async function listBillingTargets(baseDate: string): Promise<BillingTarget[]> {
  const customers = await db.customer.findMany({
    where: { sales: { some: UNBILLED_SALE } },
    include: billingInclude,
    orderBy: { code: "asc" },
  });
  return customers.flatMap((customer) => {
    const closingDate = latestClosingDate(baseDate, customer.closingDay);
    const sales = customer.sales.filter((sale) => toIsoDate(sale.salesDate) <= closingDate);
    const last = customer.invoices[0];
    // 同じ締日を請求したあとに計上した売上は、次の締日でまとめる
    if (sales.length === 0 || (last && toIsoDate(last.closingDate) >= closingDate)) return [];
    const tax = summarizeTax(
      sales.flatMap((sale) => sale.lines),
      customer.taxRounding,
    );
    return [
      {
        customerId: customer.id,
        code: customer.code,
        name: customer.name,
        closingDate,
        dueDate: paymentDueDate(closingDate, customer),
        saleCount: sales.length,
        subtotal: tax.subtotal,
        taxAmount: tax.taxAmount,
        totalAmount: tax.totalAmount,
        isNegative: tax.totalAmount.isNegative(),
      },
    ];
  });
}

/** まだ請求していない売上がある得意先。締日は問わない */
export async function listUnbilledCustomers() {
  const customers = await db.customer.findMany({
    where: { sales: { some: UNBILLED_SALE } },
    select: {
      id: true,
      code: true,
      name: true,
      closingDay: true,
      paymentMonthOffset: true,
      paymentDay: true,
      sales: { where: UNBILLED_SALE, select: { amount: true } },
    },
    orderBy: { code: "asc" },
  });
  return customers.map(({ sales, ...customer }) => ({
    ...customer,
    saleCount: sales.length,
    amount: sum(sales.map((sale) => sale.amount)),
  }));
}

/** 都度請求する得意先と、まだ請求していない売上 */
export async function getUnbilledSales(customerId: string) {
  return db.customer.findUnique({
    where: { id: customerId },
    include: {
      sales: {
        where: UNBILLED_SALE,
        include: {
          lines: { orderBy: { lineNumber: "asc" } },
          shipment: { select: { number: true } },
          salesOrder: { select: { number: true } },
        },
        orderBy: [{ salesDate: "asc" }, { number: "asc" }],
      },
    },
  });
}

type ReceivableSum = {
  customer_id: string;
  code: string;
  name: string;
  credit_limit: Prisma.Decimal | null;
  balance: Prisma.Decimal;
  outstanding: Prisma.Decimal;
  overdue: Prisma.Decimal;
  oldest_due: Date | null;
  unapplied: Prisma.Decimal;
};

/** 得意先ごとの売掛金。残高は台帳、期限超過は請求ごとの未入金額から求める */
export async function listReceivables(today = businessToday()) {
  const rows = await db.$queryRaw<ReceivableSum[]>`
    SELECT c.id AS customer_id, c.code, c.name, c.credit_limit,
      COALESCE(e.balance, 0) AS balance,
      COALESCE(i.outstanding, 0) AS outstanding,
      COALESCE(i.overdue, 0) AS overdue,
      i.oldest_due,
      COALESCE(p.unapplied, 0) AS unapplied
    FROM customers c
    LEFT JOIN (
      SELECT customer_id, SUM(amount) AS balance FROM receivable_entries GROUP BY customer_id
    ) e ON e.customer_id = c.id
    LEFT JOIN (
      SELECT customer_id,
        SUM(total_amount - paid_amount) AS outstanding,
        SUM(total_amount - paid_amount) FILTER (WHERE due_date < ${today}::date) AS overdue,
        MIN(due_date) AS oldest_due
      FROM invoices WHERE cancelled_at IS NULL AND paid_amount < total_amount GROUP BY customer_id
    ) i ON i.customer_id = c.id
    LEFT JOIN (
      SELECT customer_id, SUM(amount + fee_amount - allocated_amount) AS unapplied
      FROM payments WHERE cancelled_at IS NULL GROUP BY customer_id
    ) p ON p.customer_id = c.id
    WHERE COALESCE(e.balance, 0) <> 0 OR COALESCE(i.outstanding, 0) > 0 OR COALESCE(p.unapplied, 0) > 0
    ORDER BY COALESCE(i.overdue, 0) DESC, COALESCE(e.balance, 0) DESC, c.code`;
  return rows.map((row) => ({
    customerId: row.customer_id,
    code: row.code,
    name: row.name,
    creditLimit: row.credit_limit && toDecimal(row.credit_limit),
    /** 請求済の売掛金から、入金(未消込を含む)を引いた残高 */
    balance: toDecimal(row.balance),
    outstanding: toDecimal(row.outstanding),
    overdue: toDecimal(row.overdue),
    oldestDue: row.oldest_due,
    unapplied: toDecimal(row.unapplied),
  }));
}

export type ReceivableRow = Awaited<ReturnType<typeof listReceivables>>[number];

const entryInclude = {
  invoice: { select: { id: true, number: true, dueDate: true } },
  payment: { select: { id: true, number: true, method: true } },
} satisfies Prisma.ReceivableEntryInclude;

/** 売掛金元帳。期間より前の残高を繰り越して、残高を 1 行ずつ計算する */
export async function getReceivableLedger(customerId: string, { from, to }: { from: string; to: string }) {
  const [opening, entries] = await Promise.all([
    from
      ? db.receivableEntry.aggregate({
          where: { customerId, entryDate: { lt: fromIsoDate(from) } },
          _sum: { amount: true },
        })
      : null,
    db.receivableEntry.findMany({
      where: { customerId, entryDate: dateRange(from, to) },
      include: entryInclude,
      orderBy: [{ entryDate: "asc" }, { id: "asc" }],
    }),
  ]);
  const carried = sum([opening?._sum.amount ?? 0]);
  const rows = entries.map((entry, index) => ({
    ...entry,
    balance: carried.add(sum(entries.slice(0, index + 1).map((row) => row.amount))),
  }));
  return { carried, rows, closing: rows.at(-1)?.balance ?? carried };
}

export type LedgerRow = Awaited<ReturnType<typeof getReceivableLedger>>["rows"][number];
