import { type PaymentDetail, paymentStatusOf, unappliedOf } from "@/features/payments/queries";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS } from "@/features/payments/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

export const PAYMENT_COLUMNS: readonly Column<PaymentDetail>[] = [
  ["入金番号", (row) => row.number],
  ["入金日", (row) => formatDate(row.receivedOn)],
  ["得意先コード", (row) => row.customer.code],
  ["得意先名", (row) => row.customer.name],
  ["入金方法", (row) => PAYMENT_METHOD_LABELS[row.method]],
  ["振込名義", (row) => row.payerName],
  ["入金額", (row) => row.amount.toString(), "number"],
  ["振込手数料", (row) => row.feeAmount.toString(), "number"],
  ["消込額", (row) => (row.cancelledAt ? "0" : row.allocatedAmount.toString()), "number"],
  ["未消込", (row) => (row.cancelledAt ? "0" : unappliedOf(row).toString()), "number"],
  ["請求番号", (row) => [...new Set(row.allocations.map((item) => item.invoice.number))].join("、")],
  ["備考", (row) => row.notes],
  ["状態", (row) => PAYMENT_STATUS[paymentStatusOf(row)].label],
];
