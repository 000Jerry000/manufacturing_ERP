import "server-only";
import { z } from "zod";
import { PURCHASE_TAX_ROUNDING } from "@/features/purchase-orders/schema";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { sum, summarizeTax } from "@/lib/money";
import { closingPeriodPaidIn } from "@/lib/payment-terms";
import { db } from "@/server/db";

/**
 * 仕入先と外注先への支払予定。検収(入荷)した金額から返品を引き、仕入先ごとの締日と支払日でまとめる。
 * 仕入先の請求書と照らし合わせるための金額で、実際に支払ったかどうかは記録しない。
 * 呼び出し側で PAYABLE_PERMISSIONS を確認してから使うこと。
 */

export const payableSchema = z.object({ month: listParams.month });

const lineSelect = { amount: true, purchaseOrderLine: { select: { taxRate: true } } } as const;

/** その月(YYYY-MM)に支払う金額。支払日の早い順 */
export async function listPayables(month: string, today = businessToday()) {
  const suppliers = await db.supplier.findMany({
    select: { id: true, code: true, name: true, closingDay: true, paymentMonthOffset: true, paymentDay: true },
  });
  const periods = new Map(suppliers.map((supplier) => [supplier.id, closingPeriodPaidIn(month, supplier)]));
  if (periods.size === 0) return [];
  // 締日は仕入先によって違うため、いちばん広い期間で読み込み、仕入先ごとの期間に分ける
  const dates = [...periods.values()];
  const range = {
    gte: fromIsoDate(dates.map(({ from }) => from).toSorted()[0]!),
    lte: fromIsoDate(dates.map(({ to }) => to).toSorted().at(-1)!),
  };
  const [receipts, returns] = await Promise.all([
    db.goodsReceipt.findMany({
      where: { cancelledAt: null, receiptDate: range },
      select: { supplierId: true, receiptDate: true, lines: { select: lineSelect } },
    }),
    db.purchaseReturn.findMany({
      where: { cancelledAt: null, returnDate: range },
      select: {
        supplierId: true,
        returnDate: true,
        lines: { select: { amount: true, goodsReceiptLine: { select: lineSelect } } },
      },
    }),
  ]);
  const isInPeriod = (supplierId: string, date: Date) => {
    const { from, to } = periods.get(supplierId)!;
    return from <= toIsoDate(date) && toIsoDate(date) <= to;
  };
  const received = Map.groupBy(
    receipts.filter((row) => isInPeriod(row.supplierId, row.receiptDate)),
    (row) => row.supplierId,
  );
  const returned = Map.groupBy(
    returns.filter((row) => isInPeriod(row.supplierId, row.returnDate)),
    (row) => row.supplierId,
  );
  return suppliers
    .filter(({ id }) => received.has(id) || returned.has(id))
    .map((supplier) => {
      const period = periods.get(supplier.id)!;
      const inLines = (received.get(supplier.id) ?? []).flatMap((row) => row.lines);
      const outLines = (returned.get(supplier.id) ?? []).flatMap((row) => row.lines);
      const tax = summarizeTax(
        [
          ...inLines.map((line) => ({ amount: line.amount, taxRate: line.purchaseOrderLine.taxRate })),
          ...outLines.map((line) => ({
            amount: line.amount.neg(),
            taxRate: line.goodsReceiptLine.purchaseOrderLine.taxRate,
          })),
        ],
        PURCHASE_TAX_ROUNDING,
      );
      return {
        ...supplier,
        ...period,
        receiptCount: received.get(supplier.id)?.length ?? 0,
        received: sum(inLines.map((line) => line.amount)),
        returned: sum(outLines.map((line) => line.amount)),
        taxAmount: tax.taxAmount,
        totalAmount: tax.totalAmount,
        /** 締日を過ぎて、これ以上は増えない */
        isClosed: period.to < today,
      };
    })
    .toSorted((a, b) => a.dueDate.localeCompare(b.dueDate) || a.code.localeCompare(b.code));
}

export type PayableRow = Awaited<ReturnType<typeof listPayables>>[number];

export const addPayables = (rows: PayableRow[]) => ({
  received: sum(rows.map((row) => row.received)),
  returned: sum(rows.map((row) => row.returned)),
  taxAmount: sum(rows.map((row) => row.taxAmount)),
  totalAmount: sum(rows.map((row) => row.totalAmount)),
});
