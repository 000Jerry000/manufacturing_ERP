import type { QuotationDetail, QuotationRow } from "@/features/quotations/queries";
import { QUOTATION_DISPLAY_STATUS, quotationStatusOf } from "@/features/quotations/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatDate } from "@/lib/format";

export const QUOTATION_LIST_COLUMNS: readonly Column<QuotationRow>[] = [
  ["見積番号", (row) => row.number],
  ["見積日", (row) => formatDate(row.issueDate)],
  ["得意先コード", (row) => row.customer.code],
  ["得意先名", (row) => row.customer.name],
  ["件名", (row) => row.subject],
  ["小計(税抜)", (row) => row.subtotal.toString(), "number"],
  ["消費税", (row) => row.taxAmount.toString(), "number"],
  ["合計(税込)", (row) => row.totalAmount.toString(), "number"],
  ["有効期限", (row) => formatDate(row.validUntil)],
  ["営業担当", (row) => row.salesRep?.name ?? ""],
  ["状態", (row) => QUOTATION_DISPLAY_STATUS[quotationStatusOf(row, businessToday())].label],
  ["差し戻し理由", (row) => row.rejectionReason],
  ["失注理由", (row) => row.lostReason],
];

/** 監査ログに残す項目 */
export const QUOTATION_AUDIT_COLUMNS: readonly Column<QuotationDetail>[] = [
  ["得意先", (row) => row.customer.name],
  ["件名", (row) => row.subject],
  ["営業担当", (row) => row.salesRep?.name ?? ""],
  ["引合日", (row) => (row.inquiryDate ? formatDate(row.inquiryDate) : "")],
  ["引合内容", (row) => row.inquiryNotes],
  ["見積日", (row) => formatDate(row.issueDate)],
  ["有効期限", (row) => formatDate(row.validUntil)],
  ["納期", (row) => row.deliveryTerms],
  ["受渡場所", (row) => row.deliveryPlace],
  ["支払条件", (row) => row.paymentTerms],
  ["合計(税込)", (row) => row.totalAmount.toString()],
  ["備考", (row) => row.notes],
  ["社内メモ", (row) => row.internalNotes],
];
