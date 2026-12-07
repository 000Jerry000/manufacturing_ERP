import "server-only";
import { UNBILLED_SALE } from "@/features/sales/queries";
import type { Prisma } from "@/generated/prisma/client";
import { type Decimal, type DecimalInput, lineAmount, sum, summarizeTax, toDecimal } from "@/lib/money";

/** 金額はすべて税込 */
export type CreditStatus = {
  /** 与信限度額。null は限度なし */
  limit: Decimal | null;
  /** 確定した受注のうち、まだ出荷していない分 */
  openOrders: Decimal;
  /** 出荷したが、まだ請求していない分(検収待ちを含む) */
  unbilled: Decimal;
  /** 請求したが、まだ入金されていない分。前受があれば差し引く */
  receivable: Decimal;
  used: Decimal;
};

type PricedLine = { quantity: DecimalInput; unitPrice: DecimalInput; taxRate: number };

const amountsOf = (lines: PricedLine[]) =>
  lines.map((line) => ({ amount: lineAmount(line.quantity, line.unitPrice), taxRate: line.taxRate }));

/** 得意先の与信の使用状況。受注してから入金されるまでの金額を合計する */
export async function getCreditStatus(
  tx: Prisma.TransactionClient,
  customerId: string,
): Promise<CreditStatus> {
  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: { creditLimit: true, taxRounding: true },
  });
  const [orders, sales, waiting, entries] = await Promise.all([
    tx.salesOrder.findMany({
      where: { customerId, status: "CONFIRMED" },
      select: { taxRounding: true, lines: true },
    }),
    tx.saleLine.findMany({
      where: { sale: { ...UNBILLED_SALE, customerId } },
      select: { amount: true, taxRate: true },
    }),
    tx.shipmentLine.findMany({
      where: { shipment: { customerId, recognition: "ACCEPTANCE", acceptedOn: null, cancelledAt: null } },
      select: { quantity: true, salesOrderLine: true },
    }),
    tx.receivableEntry.aggregate({ where: { customerId }, _sum: { amount: true } }),
  ]);
  const openOrders = sum(
    orders.map(
      (order) =>
        summarizeTax(
          amountsOf(order.lines.map((line) => ({ ...line, quantity: line.quantity.sub(line.shippedQuantity) }))),
          order.taxRounding,
        ).totalAmount,
    ),
  );
  const unbilled = summarizeTax(
    [...sales, ...amountsOf(waiting.map((line) => ({ ...line.salesOrderLine, quantity: line.quantity })))],
    customer.taxRounding,
  ).totalAmount;
  const receivable = sum([entries._sum.amount ?? 0]);
  return {
    limit: customer.creditLimit && toDecimal(customer.creditLimit),
    openOrders,
    unbilled,
    receivable,
    used: sum([openOrders, unbilled, receivable]),
  };
}

/** amount を加えると限度額を超えるか */
export const exceedsCredit = ({ limit, used }: CreditStatus, amount: { toString(): string }) =>
  limit !== null && used.add(toDecimal(amount)).gt(limit);
