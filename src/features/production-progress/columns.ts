import type { ProcessResult, ProgressRow } from "@/features/production-progress/queries";
import { PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDecimal } from "@/lib/format";
import { sum } from "@/lib/money";

export const PROGRESS_COLUMNS: readonly Column<ProgressRow>[] = [
  ["製造番号", (row) => row.number],
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["得意先", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["担当部署", (row) => row.department?.name ?? ""],
  ["責任者", (row) => row.manager?.name ?? ""],
  ["製造数", (row) => row.quantity.toString(), "number"],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["完了の見込み日", (row) => row.delay.forecast.replaceAll("-", "/")],
  ["予定の進み具合(%)", (row) => String(row.planned), "number"],
  ["実際の進み具合(%)", (row) => String(row.actual), "number"],
  ["差", (row) => String(row.gap), "number"],
  ["遅れの原因", (row) => row.delay.cause],
  [
    "工程ごとの処理数",
    (row) =>
      row.operations
        .map((step) => `${step.process.name} ${formatDecimal(sum([step.goodQuantity, step.defectQuantity]))}`)
        .join(" / "),
  ],
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
];

export const PROCESS_RESULT_COLUMNS: readonly Column<ProcessResult>[] = [
  ["工程", (row) => row.name],
  ["終わる予定だった件数", (row) => String(row.due), "number"],
  ["予定日までに終わった件数", (row) => String(row.onTime), "number"],
  ["終わった件数", (row) => String(row.completed), "number"],
  ["良品数", (row) => String(row.good), "number"],
  ["不良数", (row) => String(row.defect), "number"],
  ["不良率(%)", (row) => row.defectPercent.toFixed(1), "number"],
  ["予定時間(分)", (row) => (row.isOutsourced ? "" : String(row.plannedMinutes)), "number"],
  ["実績時間(分)", (row) => (row.isOutsourced ? "" : String(row.actualMinutes)), "number"],
];
