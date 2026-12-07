import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { type Decimal, lineAmount, sum, summarizeTax, toDecimal } from "@/lib/money";

export type CreditStatus = {
  /** 与信限度額。null は限度なし */
  limit: Decimal | null;
  /** 確定した受注のうち、まだ出荷していない分(税込) */
  openOrders: Decimal;
  used: Decimal;
};

/** 得意先の与信の使用状況。確定した受注残を対象にする */
export async function getCreditStatus(
  tx: Prisma.TransactionClient,
  customerId: string,
): Promise<CreditStatus> {
  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: { creditLimit: true },
  });
  const orders = await tx.salesOrder.findMany({
    where: { customerId, status: "CONFIRMED" },
    select: {
      taxRounding: true,
      lines: { select: { quantity: true, shippedQuantity: true, unitPrice: true, taxRate: true } },
    },
  });
  const openOrders = sum(
    orders.map(
      (order) =>
        summarizeTax(
          order.lines.map((line) => ({
            amount: lineAmount(line.quantity.sub(line.shippedQuantity), line.unitPrice),
            taxRate: line.taxRate,
          })),
          order.taxRounding,
        ).totalAmount,
    ),
  );
  return {
    limit: customer.creditLimit && toDecimal(customer.creditLimit),
    openOrders,
    used: openOrders,
  };
}

/** amount を加えると限度額を超えるか */
export const exceedsCredit = ({ limit, used }: CreditStatus, amount: { toString(): string }) =>
  limit !== null && used.add(toDecimal(amount)).gt(limit);
