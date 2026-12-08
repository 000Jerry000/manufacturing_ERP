import type { CompletionRow } from "@/features/completions/queries";
import { INSPECTION_STATUS } from "@/features/inspections/schema";
import { PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDateTime } from "@/lib/format";

const COST_COLUMNS: readonly Column<CompletionRow>[] = [
  ["実際原価", (row) => row.costs[0]?.totalCost.toString() ?? "", "number"],
];

export const completionColumns = (showCost: boolean): readonly Column<CompletionRow>[] => [
  ["製造番号", (row) => row.number],
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["得意先", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["担当部署", (row) => row.department?.name ?? ""],
  ["製造数", (row) => row.quantity.toString(), "number"],
  ["完成数", (row) => row.producedQuantity.toString(), "number"],
  ["単位", (row) => row.item.unit],
  ["完成率(%)", (row) => row.yieldPercent, "number"],
  ["全工程の完了", (row) => (row.finishedAt ? formatDateTime(row.finishedAt) : "")],
  ["最終検査", (row) => row.inspection?.number ?? ""],
  ["検査の状態", (row) => (row.inspection ? INSPECTION_STATUS[row.inspection.status].label : "未登録")],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["完成", (row) => (row.completedAt ? formatDateTime(row.completedAt) : "")],
  ["ロット番号", (row) => row.lot?.number ?? ""],
  ["入庫先", (row) => (row.completedAt ? (row.inspection?.warehouse?.name ?? "") : "")],
  ...(showCost ? COST_COLUMNS : []),
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
];
