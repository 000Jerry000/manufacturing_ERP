import type { ActionRow, DefectReportDetail } from "@/features/defect-reports/queries";
import {
  ACTION_STATUS,
  ACTION_TYPE_LABELS,
  DEFECT_REPORT_STATUS,
  DEFECT_SOURCE_LABELS,
  DISPOSITION_LABELS,
} from "@/features/defect-reports/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatDate, formatDateTime, toIsoDate } from "@/lib/format";

/** 期限を過ぎても実施していない対策か */
export const isOverdue = (action: { status: ActionRow["status"]; dueDate: Date }) =>
  action.status === "OPEN" && toIsoDate(action.dueDate) < businessToday();

/** 対策の進み具合。例: 確認済 1 / 3 件 */
export const actionProgress = ({ actions }: Pick<DefectReportDetail, "actions">) =>
  actions.length === 0 ? "" : `${actions.filter((row) => row.status === "VERIFIED").length} / ${actions.length}件`;

const BASE_COLUMNS: readonly Column<DefectReportDetail>[] = [
  ["不適合番号", (row) => row.number],
  ["発生日", (row) => formatDate(row.occurredOn)],
  ["見つけた場面", (row) => DEFECT_SOURCE_LABELS[row.source]],
  ["品目コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["検査番号", (row) => row.inspection?.number ?? ""],
  ["製造番号", (row) => row.productionOrder?.number ?? ""],
  ["得意先", (row) => row.customer?.name ?? ""],
  ["仕入先", (row) => row.supplier?.name ?? ""],
  ["不良の分類", (row) => row.defectCategory.name],
  ["数量", (row) => row.quantity.toString(), "number"],
  ["単位", (row) => row.item.unit],
  ["不適合の内容", (row) => row.description],
  ["報告した人", (row) => row.reporter.name],
  ["原因", (row) => row.cause],
  ["不適合品の扱い", (row) => (row.disposition ? DISPOSITION_LABELS[row.disposition] : "")],
  ["扱いの補足", (row) => row.dispositionNotes],
];

export const DEFECT_REPORT_COLUMNS: readonly Column<DefectReportDetail>[] = [
  ...BASE_COLUMNS,
  ["対策の件数", (row) => String(row.actions.length), "number"],
  ["確認済の対策", (row) => String(row.actions.filter((action) => action.status === "VERIFIED").length), "number"],
  ["状態", (row) => DEFECT_REPORT_STATUS[row.status].label],
  ["完了日", (row) => (row.closedAt ? businessToday(row.closedAt).replaceAll("-", "/") : "")],
];

/** 監査ログで比べる項目。状態と対策は、操作ごとに別の記録として残す */
export const DEFECT_REPORT_AUDIT_COLUMNS = BASE_COLUMNS;

export const ACTION_COLUMNS: readonly Column<ActionRow>[] = [
  ["不適合番号", (row) => row.defectReport.number],
  ["品目コード", (row) => row.defectReport.item.code],
  ["品名", (row) => row.defectReport.item.name],
  ["不良の分類", (row) => row.defectReport.defectCategory.name],
  ["対策の種類", (row) => ACTION_TYPE_LABELS[row.type]],
  ["対策の内容", (row) => row.description],
  ["担当する人", (row) => row.assignee.name],
  ["部署", (row) => row.assignee.department.name],
  ["期限", (row) => formatDate(row.dueDate)],
  ["期限の超過", (row) => (isOverdue(row) ? "超過" : "")],
  ["状態", (row) => ACTION_STATUS[row.status].label],
  ["実施日", (row) => (row.completedOn ? formatDate(row.completedOn) : "")],
  ["実施した内容", (row) => row.result],
  ["確認した結果", (row) => row.verification],
  ["確認した人", (row) => row.verifiedBy?.name ?? ""],
  ["確認日時", (row) => (row.verifiedAt ? formatDateTime(row.verifiedAt) : "")],
];
