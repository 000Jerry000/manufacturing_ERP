import type { PurchaseOrderDetail, PurchaseOrderRow } from "@/features/purchase-orders/queries";
import { PURCHASE_ORDER_TYPE_LABELS, purchaseOrderProgress } from "@/features/purchase-orders/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<PurchaseOrderRow>[] = [
  ["小計(税抜)", (row) => row.subtotal.toString(), "yen"],
  ["消費税", (row) => row.taxAmount.toString(), "yen"],
  ["合計(税込)", (row) => row.totalAmount.toString(), "yen"],
];

export const purchaseOrderListColumns = (showPrice: boolean): readonly Column<PurchaseOrderRow>[] => [
  ["発注番号", (row) => row.number],
  ["区分", (row) => PURCHASE_ORDER_TYPE_LABELS[row.type]],
  ["発注日", (row) => formatDate(row.orderDate)],
  ["仕入先コード", (row) => row.supplier.code],
  ["仕入先名", (row) => row.supplier.name],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["納期", (row) => [...new Set(row.lines.map((line) => formatDate(line.dueDate)))].toSorted().join("、")],
  ["作成者", (row) => row.createdBy?.name ?? ""],
  ["状態", (row) => purchaseOrderProgress(row).label],
];

export const PURCHASE_ORDER_AUDIT_COLUMNS: readonly Column<PurchaseOrderDetail>[] = [
  ["区分", (row) => PURCHASE_ORDER_TYPE_LABELS[row.type]],
  ["仕入先", (row) => row.supplier.name],
  ["発注日", (row) => formatDate(row.orderDate)],
  ["対象の指示書", (row) => row.productionOrder?.number ?? ""],
  ["納入場所", (row) => row.deliveryPlace],
  ["支給品", (row) => row.suppliedItems],
  ["加工の指示", (row) => row.workInstructions],
  ["合計(税込)", (row) => row.totalAmount.toString()],
  ["備考", (row) => row.notes],
  ["社内メモ", (row) => row.internalNotes],
];
