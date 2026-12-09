import "server-only";
import { UNBILLED_SALE } from "@/features/sales/queries";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { sum } from "@/lib/money";
import { addMonths } from "@/lib/work-calendar";
import { lastDayOfMonth } from "@/server/closing";
import { type DbClient, db } from "@/server/db";

/** 月の範囲(終わりの日を含まない) */
const rangeOf = (month: string) => ({ gte: fromIsoDate(`${month}-01`), lt: fromIsoDate(`${addMonths(month, 1)}-01`) });

/** 締めた月の一覧。新しい順 */
export const listClosings = () =>
  db.monthlyClosing.findMany({ orderBy: { month: "desc" }, include: { closedBy: { select: { name: true } } } });

/**
 * 次に締める月。締めた月がなければ、先月を候補にする。
 * 終わっていない月は締められないため、今月以降なら null
 */
export async function nextClosingMonth(today: string, client: DbClient = db): Promise<string | null> {
  const latest = await client.monthlyClosing.findFirst({ orderBy: { month: "desc" } });
  const month = latest ? addMonths(toIsoDate(latest.month).slice(0, 7), 1) : addMonths(today.slice(0, 7), -1);
  return lastDayOfMonth(month) < today ? month : null;
}

/** 締める前に確かめる、その月の数字と、済ませていない仕事 */
export async function summarizeMonth(month: string, client: DbClient = db) {
  const range = rangeOf(month);
  const [sales, invoices, payments, movements, unbilled, inspections, stocktakes] = await Promise.all([
    client.sale.findMany({ where: { salesDate: range }, select: { amount: true } }),
    client.invoice.findMany({ where: { issueDate: range, cancelledAt: null }, select: { totalAmount: true } }),
    client.payment.findMany({ where: { receivedOn: range, cancelledAt: null }, select: { amount: true } }),
    client.stockMovement.count({ where: { movedOn: range } }),
    client.sale.count({ where: { ...UNBILLED_SALE, salesDate: range } }),
    client.inspection.count({ where: { inspectionDate: range, status: { in: ["DRAFT", "PENDING"] } } }),
    client.stocktake.count({ where: { countDate: range, status: { in: ["COUNTING", "PENDING"] } } }),
  ]);
  return {
    month,
    through: lastDayOfMonth(month),
    salesAmount: sum(sales.map((row) => row.amount)),
    invoicedAmount: sum(invoices.map((row) => row.totalAmount)),
    receivedAmount: sum(payments.map((row) => row.amount)),
    movements,
    /** 締めても登録できるが、確かめてほしいもの */
    warnings: [
      unbilled > 0 && {
        label: "請求していない売上",
        count: unbilled,
        href: `/sales?status=UNBILLED&from=${month}-01&to=${lastDayOfMonth(month)}`,
      },
      inspections > 0 && { label: "承認していない検査", count: inspections, href: "/inspections?status=PENDING" },
      stocktakes > 0 && { label: "承認していない棚卸", count: stocktakes, href: "/stocktakes" },
    ].filter((row) => row !== false),
  };
}

export type MonthSummary = Awaited<ReturnType<typeof summarizeMonth>>;
