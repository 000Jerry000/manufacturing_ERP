import "server-only";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import { billingLabel } from "@/features/invoices/schema";
import type { PaymentListParams, PaymentStatus } from "@/features/payments/schema";
import type { Prisma } from "@/generated/prisma/client";
import { formatDate } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で payments.view を確認してから使うこと */

export const paymentInclude = {
  customer: { select: { id: true, code: true, name: true } },
  createdBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
  allocations: {
    orderBy: { id: "asc" },
    include: {
      invoice: {
        select: {
          id: true,
          number: true,
          billingType: true,
          closingDate: true,
          dueDate: true,
          totalAmount: true,
          paidAmount: true,
        },
      },
      createdBy: { select: { name: true } },
    },
  },
} satisfies Prisma.PaymentInclude;

export type PaymentDetail = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

/** まだ請求に割り当てていない金額 */
export const unappliedOf = (row: Pick<PaymentDetail, "amount" | "feeAmount" | "allocatedAmount">): Decimal =>
  toDecimal(row.amount).add(toDecimal(row.feeAmount)).sub(toDecimal(row.allocatedAmount));

export const paymentStatusOf = (
  row: Pick<PaymentDetail, "cancelledAt" | "amount" | "feeAmount" | "allocatedAmount">,
): PaymentStatus => (row.cancelledAt ? "CANCELLED" : unappliedOf(row).gt(0) ? "UNAPPLIED" : "APPLIED");

/** 消込が残っている入金の ID。3 つの列の計算を含むため、SQL で調べる */
async function unappliedIds() {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM payments WHERE cancelled_at IS NULL AND allocated_amount < amount + fee_amount`;
  return rows.map((row) => row.id);
}

async function whereOf({ q, method, status, from, to }: PaymentListParams): Promise<Prisma.PaymentWhereInput> {
  const halfWidth = q.normalize("NFKC");
  const unapplied = status === "UNAPPLIED" || status === "APPLIED" ? await unappliedIds() : [];
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { payerName: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
        { allocations: { some: { invoice: { number: { contains: halfWidth, mode: "insensitive" } } } } },
      ],
    }),
    ...(method !== "ALL" && { method }),
    ...(status === "CANCELLED" && { cancelledAt: { not: null } }),
    ...(status === "UNAPPLIED" && { id: { in: unapplied } }),
    ...(status === "APPLIED" && { cancelledAt: null, id: { notIn: unapplied } }),
    receivedOn: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: PaymentListParams): Prisma.PaymentOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listPayments(params: PaymentListParams) {
  const where = await whereOf(params);
  const [total, rows, totals] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({ where, include: paymentInclude, orderBy: orderOf(params), ...pageOf(params) }),
    db.payment.aggregate({
      where: { AND: [where, { cancelledAt: null }] },
      _sum: { amount: true, feeAmount: true },
    }),
  ]);
  return { total, rows, amount: sum([totals._sum.amount ?? 0]), fee: sum([totals._sum.feeAmount ?? 0]) };
}

export async function listPaymentsForExport(params: PaymentListParams) {
  return db.payment.findMany({ where: await whereOf(params), include: paymentInclude, orderBy: orderOf(params) });
}

export async function getPayment(id: string) {
  return db.payment.findUnique({ where: { id }, include: paymentInclude });
}

/** 消込の画面に渡す、入金が残っている請求。支払期限の早い順 */
export async function listOpenInvoices(customerId: string) {
  const rows = await db.invoice.findMany({
    where: { ...OPEN_INVOICE, customerId },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    billing: billingLabel(row),
    dueDate: formatDate(row.dueDate),
    totalAmount: row.totalAmount.toString(),
    outstanding: row.totalAmount.sub(row.paidAmount).toString(),
  }));
}

export type OpenInvoice = Awaited<ReturnType<typeof listOpenInvoices>>[number];
