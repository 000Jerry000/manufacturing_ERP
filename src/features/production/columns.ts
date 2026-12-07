import type { ProductionOrderDetail, ProductionOrderRow } from "@/features/production/queries";
import { PRIORITY_LABELS, PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

export const PRODUCTION_LIST_COLUMNS: readonly Column<ProductionOrderRow>[] = [
  ["製造番号", (row) => row.number],
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["図番", (row) => row.item.product?.drawingNumber ?? ""],
  ["数量", (row) => row.quantity.toString(), "number"],
  ["単位", (row) => row.item.unit],
  ["完成数", (row) => row.completedQuantity.toString(), "number"],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["得意先", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["優先度", (row) => PRIORITY_LABELS[row.priority]],
  ["開始予定日", (row) => formatDate(row.plannedStart)],
  ["完了予定日", (row) => formatDate(row.plannedEnd)],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
];

/** 監査ログに残す項目 */
export const PRODUCTION_AUDIT_COLUMNS: readonly Column<ProductionOrderDetail>[] = [
  ["製品", (row) => `${row.item.code} ${row.item.name}`],
  ["数量", (row) => `${row.quantity}${row.item.unit}`],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["優先度", (row) => PRIORITY_LABELS[row.priority]],
  ["開始予定日", (row) => formatDate(row.plannedStart)],
  ["完了予定日", (row) => formatDate(row.plannedEnd)],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["備考", (row) => row.notes],
];
