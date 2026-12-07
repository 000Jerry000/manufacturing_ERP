import { BOARD_STATE, type BoardRow } from "@/features/process-board/queries";
import { PRIORITY_LABELS, workOrderNumber } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

export const BOARD_COLUMNS: readonly Column<BoardRow>[] = [
  ["作業指示番号", (row) => workOrderNumber(row.order.number, row.operation.sequence)],
  ["工程", (row) => row.operation.process.name],
  ["担当者・外注先", (row) => (row.operation.isOutsourced ? row.operation.supplier : row.operation.assignee)?.name ?? ""],
  ["製造番号", (row) => row.order.number],
  ["製品コード", (row) => row.order.item.code],
  ["製品名", (row) => row.order.item.name],
  ["得意先名", (row) => row.order.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["優先度", (row) => PRIORITY_LABELS[row.order.priority]],
  ["開始予定日", (row) => formatDate(row.operation.plannedStart)],
  ["完了予定日", (row) => formatDate(row.operation.plannedEnd)],
  ["製造数", (row) => row.order.quantity.toString(), "number"],
  ["良品数", (row) => row.operation.goodQuantity.toString(), "number"],
  ["不良数", (row) => row.operation.defectQuantity.toString(), "number"],
  ["手元の未処理数", (row) => row.remaining.toString(), "number"],
  ["予定時間(分)", (row) => row.operation.plannedMinutes.toString(), "number"],
  ["実績時間(分)", (row) => String(row.spentMinutes), "number"],
  ["状況", (row) => BOARD_STATE[row.state].label],
  ["遅れ", (row) => (row.isLate ? "遅れ" : "")],
];
