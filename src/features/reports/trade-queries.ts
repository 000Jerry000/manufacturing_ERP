import "server-only";
import type { MonthRange } from "@/features/reports/period";
import { boundsOf, fillMonths, openInvoicesAsOf, percentOf, salesByMonth } from "@/features/reports/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, toIsoDate } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 前年との比較、見積、請求と入金の集計。
 * 呼び出し側で、帳票ごとの権限(REPORTS)を確認してから使うこと。原価と粗利の表示には costs.view も必要。
 */

type Numeric = Prisma.Decimal | null;
const of = (value: Numeric | undefined) => toDecimal(value ?? 0);

const DAY = 86_400_000;
/** from から to までの日数 */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

// ---- 前年との比較 ------------------------------------------

/** このシステムで計上した売上に、使い始める前の売上を加えた、月ごとの金額 */
export async function salesWithPrior(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const [sales, prior] = await Promise.all([
    salesByMonth(range),
    db.priorSale.findMany({ where: { month: { gte: start, lte: end } }, select: { month: true, amount: true, cost: true } }),
  ]);
  return sales.map(({ month, amount, cost }) => {
    const before = prior.find((row) => toIsoDate(row.month).startsWith(month));
    return { month, amount: amount.add(of(before?.amount)), cost: cost.add(of(before?.cost)) };
  });
}

/** 売上を前年の同じ月と比べる。前年の売上がない月と、途中までしか売上がない今月は、増減を求めない */
export async function salesYearOverYear(range: MonthRange, today = businessToday()) {
  const [current, previous] = await Promise.all([
    salesWithPrior(range),
    salesWithPrior({ from: addMonths(range.from, -12), to: addMonths(range.to, -12) }),
  ]);
  return current.map((row, index) => {
    const before = previous[index]!;
    const isCurrent = row.month === today.slice(0, 7);
    return { ...row, previousAmount: before.amount, previousCost: before.cost, isCurrent };
  });
}

export type YearOverYearRow = Awaited<ReturnType<typeof salesYearOverYear>>[number];

/** 前年と比べられる月だけの合計 */
export function comparableTotal(rows: YearOverYearRow[]): YearOverYearRow {
  const closed = rows.filter((row) => !row.isCurrent && row.previousAmount.gt(0));
  const total = (key: "amount" | "cost" | "previousAmount" | "previousCost") => sum(closed.map((row) => row[key]));
  return {
    month: "",
    amount: total("amount"),
    cost: total("cost"),
    previousAmount: total("previousAmount"),
    previousCost: total("previousCost"),
    isCurrent: false,
  };
}

/** 前年の同じ月からの増減(%) */
export const growthOf = (row: Pick<YearOverYearRow, "amount" | "previousAmount" | "isCurrent">) =>
  row.isCurrent ? "" : percentOf(row.amount.sub(row.previousAmount), row.previousAmount);

// ---- 見積 --------------------------------------------------

/** 期間内に提出した見積と、その結果 */
async function submittedQuotations(range: MonthRange) {
  const { start, end } = boundsOf(range);
  const rows = await db.quotation.findMany({
    where: { submittedOn: { gte: start, lte: end }, status: { in: ["SUBMITTED", "ORDERED", "LOST"] } },
    select: {
      id: true,
      number: true,
      subject: true,
      status: true,
      subtotal: true,
      submittedOn: true,
      lostReason: true,
      customer: { select: { id: true, code: true, name: true } },
      salesRep: { select: { id: true, code: true, name: true } },
      salesOrders: { select: { orderDate: true }, orderBy: { orderDate: "asc" }, take: 1 },
    },
    orderBy: [{ submittedOn: "desc" }, { number: "desc" }],
  });
  return rows.map(({ salesOrders, submittedOn, ...row }) => {
    const submitted = toIsoDate(submittedOn!);
    const ordered = salesOrders[0] && toIsoDate(salesOrders[0].orderDate);
    return {
      ...row,
      submittedOn: submitted,
      subtotal: toDecimal(row.subtotal),
      /** 提出から受注までの日数 */
      daysToOrder: row.status === "ORDERED" && ordered ? daysBetween(submitted, ordered) : null,
    };
  });
}

export type SubmittedQuotation = Awaited<ReturnType<typeof submittedQuotations>>[number];

export type Conversion = {
  submitted: number;
  ordered: number;
  lost: number;
  submittedAmount: Decimal;
  orderedAmount: Decimal;
  /** 受注した見積の、提出から受注までの日数の合計 */
  days: number;
};

const convert = (rows: SubmittedQuotation[]): Conversion => {
  const ordered = rows.filter((row) => row.status === "ORDERED");
  return {
    submitted: rows.length,
    ordered: ordered.length,
    lost: rows.filter((row) => row.status === "LOST").length,
    submittedAmount: sum(rows.map((row) => row.subtotal)),
    orderedAmount: sum(ordered.map((row) => row.subtotal)),
    days: ordered.reduce((total, row) => total + (row.daysToOrder ?? 0), 0),
  };
};

/** 見積を提出した月ごとの結果 */
export async function quotationsByMonth(range: MonthRange) {
  const groups = Map.groupBy(await submittedQuotations(range), (row) => row.submittedOn.slice(0, 7));
  return fillMonths(range, [], (month) => ({ month, ...convert(groups.get(month) ?? []) }));
}

export type QuotationMonth = Awaited<ReturnType<typeof quotationsByMonth>>[number];

const quotationsBy = (keyOf: (row: SubmittedQuotation) => { id: string; code: string; name: string } | null) =>
  async function load(range: MonthRange) {
    const groups = Map.groupBy(await submittedQuotations(range), (row) => keyOf(row)?.id ?? "");
    return [...groups.values()]
      .map((rows) => ({ ...(keyOf(rows[0]!) ?? { id: "", code: "", name: "担当なし" }), ...convert(rows) }))
      .toSorted((a, b) => b.submittedAmount.comparedTo(a.submittedAmount) || (a.code < b.code ? -1 : 1));
  };

export const quotationsByCustomer = quotationsBy((row) => row.customer);
export const quotationsByRep = quotationsBy((row) => row.salesRep);
export type QuotationGroup = Awaited<ReturnType<typeof quotationsByCustomer>>[number];

/** 失注した見積と、その理由 */
export const lostQuotations = async (range: MonthRange) =>
  (await submittedQuotations(range)).filter((row) => row.status === "LOST");

// ---- 請求と入金 --------------------------------------------

/** 入金が残っている請求。支払期限の早い順 */
/** 基準日に入金が残っていた請求。入金済は、基準日までの入金で消し込んだ額 */
export async function openInvoices(asOf = businessToday()) {
  const rows = await db.$queryRaw<
    { id: string; number: string; issue_date: Date; due_date: Date; total_amount: Prisma.Decimal; paid_amount: Prisma.Decimal; code: string; name: string }[]
  >`
    SELECT o.id, o.number, o.issue_date, o.due_date, o.total_amount, o.paid_amount, c.code, c.name
    FROM (${openInvoicesAsOf(asOf)}) o JOIN customers c ON c.id = o.customer_id
    ORDER BY o.due_date, o.number`;
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    issueDate: row.issue_date,
    dueDate: row.due_date,
    totalAmount: toDecimal(row.total_amount),
    paidAmount: toDecimal(row.paid_amount),
    customer: { code: row.code, name: row.name },
    lateDays: Math.max(0, daysBetween(toIsoDate(row.due_date), asOf)),
  }));
}

export type OpenInvoice = Awaited<ReturnType<typeof openInvoices>>[number];

type CollectionRow = { billed: Numeric; collected: Numeric; on_time: Numeric; invoices: number; late_days: number; paid: number };

export type Collection = {
  invoices: number;
  /** 支払期限を迎えた請求の金額(税込) */
  billed: Decimal;
  collected: Decimal;
  /** 支払期限までに入金した金額 */
  onTime: Decimal;
  /** 入金が済んだ請求の数と、期限から遅れた日数の合計(期限内は 0 日) */
  paid: number;
  lateDays: number;
};

export const addCollections = (rows: Collection[]): Collection => ({
  invoices: rows.reduce((total, row) => total + row.invoices, 0),
  billed: sum(rows.map((row) => row.billed)),
  collected: sum(rows.map((row) => row.collected)),
  onTime: sum(rows.map((row) => row.onTime)),
  paid: rows.reduce((total, row) => total + row.paid, 0),
  lateDays: rows.reduce((total, row) => total + row.lateDays, 0),
});

/**
 * 支払期限が期間内にある請求の、回収の状況。まだ期限が来ていない請求は含めない。
 * 入金は請求へ充てた金額で数え、振込手数料を当社が負担した分も回収に含める。
 */
async function collections(range: MonthRange, today: string) {
  const { start, end } = boundsOf(range);
  const rows = await db.$queryRaw<(CollectionRow & { month: string; customer_id: string })[]>`
    SELECT to_char(i.due_date, 'YYYY-MM') AS month, i.customer_id, COUNT(*)::int AS invoices,
      SUM(i.total_amount) AS billed, SUM(a.collected) AS collected, SUM(a.on_time) AS on_time,
      COUNT(*) FILTER (WHERE i.paid_amount >= i.total_amount)::int AS paid,
      COALESCE(SUM(GREATEST(a.last_paid - i.due_date, 0)) FILTER (WHERE i.paid_amount >= i.total_amount), 0)::int AS late_days
    FROM invoices i
    LEFT JOIN LATERAL (
      SELECT SUM(l.amount) AS collected, SUM(l.amount) FILTER (WHERE p.received_on <= i.due_date) AS on_time,
        MAX(p.received_on) AS last_paid
      FROM payment_allocations l JOIN payments p ON p.id = l.payment_id AND p.cancelled_at IS NULL
      WHERE l.invoice_id = i.id
    ) a ON true
    WHERE i.cancelled_at IS NULL AND i.due_date BETWEEN ${start}::date AND ${end}::date AND i.due_date < ${today}::date
    GROUP BY 1, 2`;
  return rows.map((row) => ({
    month: row.month,
    customerId: row.customer_id,
    invoices: row.invoices,
    billed: of(row.billed),
    collected: of(row.collected),
    onTime: of(row.on_time),
    paid: row.paid,
    lateDays: row.late_days,
  }));
}

/** 月ごとの入金額(入金日の月)と、期限を迎えた請求の回収 */
export async function collectionsByMonth(range: MonthRange, today = businessToday()) {
  const { start, end } = boundsOf(range);
  const [rows, payments] = await Promise.all([
    collections(range, today),
    db.$queryRaw<{ month: string; count: number; amount: Numeric; fee: Numeric }[]>`
      SELECT to_char(received_on, 'YYYY-MM') AS month, COUNT(*)::int AS count, SUM(amount) AS amount, SUM(fee_amount) AS fee
      FROM payments WHERE cancelled_at IS NULL AND received_on BETWEEN ${start}::date AND ${end}::date GROUP BY 1`,
  ]);
  const groups = Map.groupBy(rows, (row) => row.month);
  return fillMonths(range, payments, (month, received) => ({
    month,
    payments: received?.count ?? 0,
    received: of(received?.amount),
    fee: of(received?.fee),
    ...addCollections(groups.get(month) ?? []),
  }));
}

export type CollectionMonth = Awaited<ReturnType<typeof collectionsByMonth>>[number];

export async function collectionsByCustomer(range: MonthRange, today = businessToday()) {
  const groups = Map.groupBy(await collections(range, today), (row) => row.customerId);
  const customers = await db.customer.findMany({
    where: { id: { in: [...groups.keys()] } },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  return customers
    .map((customer) => ({ ...customer, ...addCollections(groups.get(customer.id)!) }))
    .toSorted((a, b) => b.billed.comparedTo(a.billed) || (a.code < b.code ? -1 : 1));
}

export type CollectionCustomer = Awaited<ReturnType<typeof collectionsByCustomer>>[number];

/** 期間内の入金。新しい順 */
export async function paymentsIn(range: MonthRange) {
  const { start, end } = boundsOf(range);
  return db.payment.findMany({
    where: { cancelledAt: null, receivedOn: { gte: start, lte: end } },
    select: {
      id: true,
      number: true,
      receivedOn: true,
      method: true,
      amount: true,
      feeAmount: true,
      allocatedAmount: true,
      customer: { select: { code: true, name: true } },
    },
    orderBy: [{ receivedOn: "desc" }, { number: "desc" }],
  });
}

export type PaymentLine = Awaited<ReturnType<typeof paymentsIn>>[number];
