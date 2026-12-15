import type { PayableRow, addPayables } from "@/features/payables/queries";
import type { Column } from "@/lib/audit";
import { formatDate, fromIsoDate } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";

export const PAYABLE_COLUMNS: readonly Column<PayableRow>[] = [
  ["支払予定日", (row) => formatDate(fromIsoDate(row.dueDate))],
  ["仕入先コード", (row) => row.code],
  ["仕入先", (row) => row.name],
  ["支払条件", (row) => formatPaymentTerms(row)],
  ["検収日(から)", (row) => formatDate(fromIsoDate(row.from))],
  ["検収日(まで)", (row) => formatDate(fromIsoDate(row.to))],
  ["検収額(税抜)", (row) => row.received.toString(), "yen"],
  ["返品(税抜)", (row) => row.returned.toString(), "yen"],
  ["消費税", (row) => row.taxAmount.toString(), "yen"],
  ["支払予定額(税込)", (row) => row.totalAmount.toString(), "yen"],
  ["締め", (row) => (row.isClosed ? "締め済" : "締め前")],
];

export const payableTotal = (total: ReturnType<typeof addPayables>): string[] => [
  "合計",
  ...Array<string>(5).fill(""),
  total.received.toString(),
  total.returned.toString(),
  total.taxAmount.toString(),
  total.totalAmount.toString(),
  "",
];
