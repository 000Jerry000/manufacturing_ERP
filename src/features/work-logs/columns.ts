import { workOrderNumber } from "@/features/production/schema";
import type { WorkLogRow } from "@/features/work-logs/queries";
import { WORK_TYPE_LABELS } from "@/features/work-logs/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDateTime } from "@/lib/format";

const COST_COLUMNS: readonly Column<WorkLogRow>[] = [
  ["労務費の単価(円/時)", (row) => row.laborRate.toString(), "number"],
  ["時間外の割増率(%)", (row) => row.overtimePremium.toString(), "number"],
  ["労務費", (row) => row.laborCost.toString(), "number"],
  ["経費", (row) => row.overheadCost.toString(), "number"],
];

export const workLogStatus = (row: Pick<WorkLogRow, "cancelledAt" | "minutes">) =>
  row.cancelledAt ? "取消" : row.minutes === null ? "作業中" : "登録済";

export const workLogColumns = (showCost: boolean): readonly Column<WorkLogRow>[] => [
  ["作業日", (row) => formatDate(row.workDate)],
  ["社員番号", (row) => row.employee.code],
  ["社員名", (row) => row.employee.name],
  ["部署", (row) => row.department.name],
  ["製造番号", (row) => row.operation.productionOrder.number],
  ["製品コード", (row) => row.operation.productionOrder.item.code],
  ["製品名", (row) => row.operation.productionOrder.item.name],
  ["作業指示番号", (row) => workOrderNumber(row.operation.productionOrder.number, row.operation.sequence)],
  ["工程", (row) => row.operation.process.name],
  ["作業の種類", (row) => WORK_TYPE_LABELS[row.workType]],
  ["開始", (row) => (row.startedAt ? formatDateTime(row.startedAt) : "")],
  ["終了", (row) => (row.endedAt ? formatDateTime(row.endedAt) : "")],
  ["休憩(分)", (row) => String(row.breakMinutes), "number"],
  ["作業時間(分)", (row) => row.minutes?.toString() ?? "", "number"],
  ["標準時間(分)", (row) => row.standardMinutes.toString(), "number"],
  ["時間外(分)", (row) => String(row.overtimeMinutes), "number"],
  ["良品数", (row) => row.goodQuantity.toString(), "number"],
  ["不良数", (row) => row.defectQuantity.toString(), "number"],
  ["不良の分類", (row) => row.defectCategory?.name ?? ""],
  ...(showCost ? COST_COLUMNS : []),
  ["備考", (row) => row.notes],
  ["状態", workLogStatus],
];
