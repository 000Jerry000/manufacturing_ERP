import { backlogAmountOf, producedPercent, shipmentProgress } from "@/features/sales-orders/progress";
import type { SalesOrderDetail, SalesOrderRow } from "@/features/sales-orders/queries";
import { SALES_ORDER_STATUS } from "@/features/sales-orders/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { progressPercent } from "@/lib/line-progress";

const dueDates = (lines: { dueDate: Date }[]) =>
  [...new Set(lines.map((line) => formatDate(line.dueDate)))].toSorted().join("、");

const PRICE_COLUMNS: readonly Column<SalesOrderRow>[] = [
  ["小計(税抜)", (row) => row.subtotal.toString(), "number"],
  ["消費税", (row) => row.taxAmount.toString(), "number"],
  ["合計(税込)", (row) => row.totalAmount.toString(), "number"],
  ["受注残高(税抜)", (row) => backlogAmountOf(row).toString(), "number"],
];

export const salesOrderListColumns = (showPrice: boolean): readonly Column<SalesOrderRow>[] => [
  ["受注番号", (row) => row.number],
  ["受注日", (row) => formatDate(row.orderDate)],
  ["得意先コード", (row) => row.customer.code],
  ["得意先名", (row) => row.customer.name],
  ["得意先注文番号", (row) => row.customerOrderNumber],
  ["件名", (row) => row.subject],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["納期", (row) => dueDates(row.lines)],
  ["完成(%)", (row) => producedPercent(row.lines)?.toString() ?? "", "number"],
  ["出荷(%)", (row) => String(progressPercent(shipmentProgress(row.lines))), "number"],
  ["営業担当", (row) => row.salesRep?.name ?? ""],
  ["状態", (row) => SALES_ORDER_STATUS[row.status].label],
];

/** 監査ログに残す項目 */
export const SALES_ORDER_AUDIT_COLUMNS: readonly Column<SalesOrderDetail>[] = [
  ["得意先", (row) => row.customer.name],
  ["見積番号", (row) => row.quotation?.number ?? ""],
  ["得意先注文番号", (row) => row.customerOrderNumber],
  ["件名", (row) => row.subject],
  ["営業担当", (row) => row.salesRep?.name ?? ""],
  ["受注日", (row) => formatDate(row.orderDate)],
  ["納入先", (row) => row.deliveryPlace],
  ["合計(税込)", (row) => row.totalAmount.toString()],
  ["備考", (row) => row.notes],
  ["社内メモ", (row) => row.internalNotes],
];
