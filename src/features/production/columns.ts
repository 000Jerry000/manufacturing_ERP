import type { CapacityRow } from "@/features/production/capacity";
import { toSteps } from "@/features/production/delay";
import type { DelayedOrder } from "@/features/production/delay-queries";
import type { ProductionOrderDetail, ProductionOrderRow } from "@/features/production/queries";
import { actualPercent } from "@/features/production/schedule";
import { PRIORITY_LABELS, PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column, Description } from "@/lib/audit";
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
  ["担当部署", (row) => row.department?.name ?? ""],
  ["責任者", (row) => row.manager?.name ?? ""],
  ["開始予定日", (row) => formatDate(row.plannedStart)],
  ["完了予定日", (row) => formatDate(row.plannedEnd)],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["進み具合(%)", (row) => String(actualPercent(toSteps(row.operations), row.quantity)), "number"],
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
];

/** 工程の能力と負荷の出力 */
export const CAPACITY_COLUMNS: readonly Column<CapacityRow>[] = [
  ["工程", (row) => row.name],
  ["1日の能力(分)", (row) => String(row.dailyCapacityMinutes), "number"],
  ["期間の能力(分)", (row) => String(row.capacityMinutes), "number"],
  ["予定を過ぎた仕事(分)", (row) => String(row.overdueMinutes), "number"],
  ["予定の仕事(分)", (row) => String(row.plannedMinutes), "number"],
  ["負荷率(%)", (row) => String(row.percent), "number"],
  ["ボトルネック", (row) => (row.isBottleneck ? "○" : "")],
  ["能力を超える日", (row) => row.overDates.map((date) => date.replaceAll("-", "/")).join("、")],
];

/** 遅れている生産の出力 */
export const DELAY_COLUMNS: readonly Column<DelayedOrder>[] = [
  ["製造番号", (row) => row.number],
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["数量", (row) => row.quantity.toString(), "number"],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["得意先", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["担当部署", (row) => row.department?.name ?? ""],
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["完了の見込み日", (row) => row.delay.forecast.replaceAll("-", "/")],
  ["遅れ(日)", (row) => String(row.delay.days), "number"],
  ["原因", (row) => row.delay.cause],
];

/** 監査ログに残す項目 */
export const PRODUCTION_AUDIT_COLUMNS: readonly Column<ProductionOrderDetail>[] = [
  ["製品", (row) => `${row.item.code} ${row.item.name}`],
  ["数量", (row) => `${row.quantity}${row.item.unit}`],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["優先度", (row) => PRIORITY_LABELS[row.priority]],
  ["担当部署", (row) => row.department?.name ?? ""],
  ["責任者", (row) => row.manager?.name ?? ""],
  ["開始予定日", (row) => formatDate(row.plannedStart)],
  ["完了予定日", (row) => formatDate(row.plannedEnd)],
  ["完成が必要な日", (row) => formatDate(row.dueDate)],
  ["備考", (row) => row.notes],
];

/** 工程ごとの担当者と注意点の変更も、監査ログに残す */
export const describeAssignees = ({ operations }: ProductionOrderDetail): Description =>
  Object.fromEntries(
    operations.flatMap((row) => [
      [`工程${row.sequence} ${row.process.name}の担当者`, row.assignee?.name ?? ""],
      [`工程${row.sequence} ${row.process.name}の注意点`, row.notes],
    ]),
  );
