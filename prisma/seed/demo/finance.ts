import { getUnbilledSales, listBillingTargets } from "@/features/invoices/queries";
import { createInvoicesSchema, individualInvoiceSchema } from "@/features/invoices/schema";
import { createIndividualInvoice, createInvoices } from "@/features/invoices/service";
import { paymentSchema } from "@/features/payments/schema";
import { createPayment } from "@/features/payments/service";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { sum } from "@/lib/money";
import { nextClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import type { Day } from "./world";

/** 直近の締めを残しておく得意先。デモで締め処理を試せるようにする */
const UNBILLED = ["C0006", "C0011"];
/** 締日を待たず、売上のたびに請求する得意先 */
const INDIVIDUAL = ["C0015"];
/** 振込手数料を差し引いて支払う得意先 */
const DEDUCTS_FEE = ["C0007", "C0013"];
const ELECTRONIC = ["C0008"];
/** 支払いが期限より遅れる得意先と、遅れる稼働日数 */
const LATE_DAYS: Record<string, number> = { C0014: 8, C0011: 25 };
const FEE = 440;

/** 経理の 1 日。締日の翌稼働日に請求し、支払期限に入金を記録する */
export class Accounting {
  async run(day: Day) {
    for (const code of INDIVIDUAL) await this.billIndividually(day, code);
    await this.bill(day);
    await this.collect(day);
  }

  private async billIndividually(day: Day, code: string) {
    const { id } = await db.customer.findUniqueOrThrow({ where: { code } });
    const customer = (await getUnbilledSales(id))!;
    if (customer.sales.length === 0) return;
    await createIndividualInvoice(
      day.as("accounting"),
      individualInvoiceSchema.parse({
        customerId: id,
        issueDate: day.date,
        dueDate: paymentDueDate(nextClosingDate(day.date, customer.closingDay), customer),
        notes: "",
        saleIds: customer.sales.map((sale) => sale.id),
      }),
    );
  }

  private async bill(day: Day) {
    const isRecent = day.daysAgo <= 22;
    const targets = (await listBillingTargets(addCalendarDays(day.date, -1))).filter(
      (row) => !row.isNegative && !(isRecent && UNBILLED.includes(row.code)),
    );
    if (targets.length === 0) return;
    await createInvoices(
      day.as("accounting"),
      createInvoicesSchema.parse({
        issueDate: day.date,
        notes: "",
        targets: targets.map(({ customerId, closingDate }) => ({ customerId, closingDate })),
      }),
    );
  }

  private async collect(day: Day) {
    const open = (
      await db.invoice.findMany({
        where: { cancelledAt: null, dueDate: { lte: fromIsoDate(day.date) } },
        include: { customer: true },
        orderBy: [{ dueDate: "asc" }, { number: "asc" }],
      })
    ).filter((row) => row.paidAmount.lt(row.totalAmount));
    const arrived = open.filter(
      (row) => day.world.calendar.shift(toIsoDate(row.dueDate), LATE_DAYS[row.customer.code] ?? 0) <= day.date,
    );
    for (const invoices of Map.groupBy(arrived, (row) => row.customerId).values()) {
      const { customer } = invoices[0]!;
      const total = sum(invoices.map((row) => row.totalAmount.sub(row.paidAmount)));
      const fee = DEDUCTS_FEE.includes(customer.code) && total.gt(FEE) ? FEE : 0;
      await createPayment(
        day.as("accounting"),
        paymentSchema.parse({
          customerId: customer.id,
          receivedOn: day.date,
          method: ELECTRONIC.includes(customer.code) ? "ELECTRONIC_CLAIM" : "TRANSFER",
          amount: total.sub(fee).toString(),
          feeAmount: fee ? String(fee) : "",
          payerName: customer.nameKana,
          notes: "",
          allocations: invoices.map((row) => ({
            invoiceId: row.id,
            amount: row.totalAmount.sub(row.paidAmount).toString(),
          })),
        }),
      );
    }
    // 請求の前に受け取り、まだ消し込んでいない入金
    if (day.daysAgo === 3) {
      const customer = await db.customer.findUniqueOrThrow({ where: { code: "C0014" } });
      await createPayment(
        day.as("accounting"),
        paymentSchema.parse({
          customerId: customer.id,
          receivedOn: day.date,
          method: "TRANSFER",
          amount: "200000",
          feeAmount: "",
          payerName: customer.nameKana,
          notes: "充てる請求を先方に確認中",
          allocations: [],
        }),
      );
    }
  }
}
