import { nextClosingMonth } from "@/features/closing/queries";
import { closeMonth } from "@/features/closing/service";
import { getUnbilledSales, listBillingTargets } from "@/features/invoices/queries";
import { createInvoicesSchema, individualInvoiceSchema } from "@/features/invoices/schema";
import { createIndividualInvoice, createInvoices } from "@/features/invoices/service";
import { paymentSchema } from "@/features/payments/schema";
import { createPayment } from "@/features/payments/service";
import { formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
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
/** 支払期限を過ぎた請求を、デモの日に必ず 1 件は残す。この稼働日数のうちに期限が来たものから選ぶ */
const OVERDUE_DAYS = 22;
const FEE = 440;
/** 請求の一部だけが入金された日と、前払いを含む入金があった日(何稼働日前か) */
const PARTIAL_DAY = 4;
const PREPAID_DAY = 3;
const PREPAID_AMOUNT = 200_000;

/** 経理の 1 日。締日の翌稼働日に請求し、支払期限に入金を記録する */
export class Accounting {
  async run(day: Day) {
    for (const code of INDIVIDUAL) await this.billIndividually(day, code);
    await this.bill(day);
    await this.collect(day);
    await this.collectEarly(day);
    await this.closeBooks(day);
  }

  /** 毎月 10 日を過ぎたら、前の月を締める。デモの日が 10 日より前なら、先月は締めずに残る */
  private async closeBooks(day: Day) {
    if (Number(day.date.slice(8)) < 10) return;
    const month = await nextClosingMonth(day.date);
    if (!month || month >= day.date.slice(0, 7)) return;
    await closeMonth(day.as("accounting"), { month, notes: "" });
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
    // 遅れる得意先の請求が、デモの日に期限を過ぎているとは限らない。すべて入金されるときは、一番少ない 1 件を待つ
    const isOverdue = (row: (typeof open)[number]) => toIsoDate(row.dueDate) < day.world.dates.at(-1)!;
    const isOneLeft = open.some((row) => isOverdue(row) && !arrived.includes(row));
    const awaited =
      day.daysAgo <= OVERDUE_DAYS && !isOneLeft
        ? arrived.filter(isOverdue).sort((a, b) => a.totalAmount.cmp(b.totalAmount))[0]
        : undefined;
    const paid = arrived.filter((row) => row !== awaited);
    for (const invoices of Map.groupBy(paid, (row) => row.customerId).values()) {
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
  }

  /** 支払期限より前に届いた入金。一部だけの入金と、次の注文の前払いを含む入金 */
  private async collectEarly(day: Day) {
    if (day.daysAgo !== PARTIAL_DAY && day.daysAgo !== PREPAID_DAY) return;
    const invoices = await db.invoice.findMany({
      where: { cancelledAt: null, paidAmount: 0, dueDate: { gte: fromIsoDate(day.world.today) } },
      include: { customer: true },
      orderBy: [{ totalAmount: "desc" }, { number: "asc" }],
    });
    const isPartial = day.daysAgo === PARTIAL_DAY;
    const invoice = invoices.at(isPartial ? 0 : -1);
    if (!invoice) throw new Error("支払期限の前の請求がないため、デモの入金を登録できません。");
    const applied = isPartial ? invoice.totalAmount.div(20_000).floor().mul(10_000) : invoice.totalAmount;
    await createPayment(
      day.as("accounting"),
      paymentSchema.parse({
        customerId: invoice.customerId,
        receivedOn: day.date,
        method: "TRANSFER",
        amount: applied.add(isPartial ? 0 : PREPAID_AMOUNT).toString(),
        feeAmount: "",
        payerName: invoice.customer.nameKana,
        notes: isPartial
          ? "先方の資金の都合により、半分を先に入金。残りは支払期限までに入金の予定。"
          : `次の注文の前払い ${formatYen(PREPAID_AMOUNT)}を含む。`,
        allocations: [{ invoiceId: invoice.id, amount: applied.toString() }],
      }),
    );
  }
}
