import { type InvoiceRow, type LedgerRow, type ReceivableRow, invoiceStatusOf } from "@/features/invoices/queries";
import { BILLING_TYPE_LABELS, INVOICE_STATUS } from "@/features/invoices/schema";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatDate } from "@/lib/format";

export const INVOICE_COLUMNS: readonly Column<InvoiceRow>[] = [
  ["請求番号", (row) => row.number],
  ["得意先コード", (row) => row.customer.code],
  ["得意先名", (row) => row.customer.name],
  ["請求の種類", (row) => BILLING_TYPE_LABELS[row.billingType]],
  ["締日", (row) => (row.billingType === "CLOSING" ? formatDate(row.closingDate) : "")],
  ["請求日", (row) => formatDate(row.issueDate)],
  ["支払期限", (row) => formatDate(row.dueDate)],
  ["小計(税抜)", (row) => row.subtotal.toString(), "number"],
  ["消費税", (row) => row.taxAmount.toString(), "number"],
  ["請求額(税込)", (row) => row.totalAmount.toString(), "number"],
  ["入金済", (row) => row.paidAmount.toString(), "number"],
  ["未入金", (row) => (row.cancelledAt ? "0" : row.totalAmount.sub(row.paidAmount).toString()), "number"],
  ["状態", (row) => INVOICE_STATUS[invoiceStatusOf(row, businessToday())].label],
];

export const RECEIVABLE_COLUMNS: readonly Column<ReceivableRow>[] = [
  ["得意先コード", (row) => row.code],
  ["得意先名", (row) => row.name],
  ["売掛金の残高", (row) => row.balance.toString(), "number"],
  ["未入金の請求", (row) => row.outstanding.toString(), "number"],
  ["うち期限超過", (row) => row.overdue.toString(), "number"],
  ["最も早い支払期限", (row) => (row.oldestDue ? formatDate(row.oldestDue) : "")],
  ["未消込の入金", (row) => row.unapplied.toString(), "number"],
  ["与信限度額", (row) => row.creditLimit?.toString() ?? "", "number"],
];

/** 台帳の行の内容 */
export function ledgerDescription(row: LedgerRow): string {
  const text =
    row.type === "INVOICE"
      ? "請求"
      : row.type === "FEE"
        ? "振込手数料"
        : `入金(${PAYMENT_METHOD_LABELS[row.payment!.method]})`;
  return row.reversesId ? `${text}の取消` : text;
}

export const LEDGER_COLUMNS: readonly Column<LedgerRow>[] = [
  ["日付", (row) => formatDate(row.entryDate)],
  ["内容", ledgerDescription],
  ["伝票番号", (row) => row.invoice?.number ?? row.payment?.number ?? ""],
  ["請求", (row) => (row.type === "INVOICE" ? row.amount.toString() : ""), "number"],
  ["入金", (row) => (row.type === "INVOICE" ? "" : row.amount.neg().toString()), "number"],
  ["残高", (row) => row.balance.toString(), "number"],
];
