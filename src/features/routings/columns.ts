import type { RoutingCalculationRow, RoutingListRow } from "@/features/routings/queries";
import type { Column } from "@/lib/audit";

/** 切断 → 旋盤加工 → 研削 */
export const routeText = (steps: { process: { name: string } }[]) => steps.map((step) => step.process.name).join(" → ");

export const ROUTING_LIST_COLUMNS: readonly Column<RoutingListRow>[] = [
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["図番", (row) => row.drawingNumber],
  ["区分", (row) => row.category.name],
  ["版", (row) => row.routing?.revision.toString() ?? "", "number"],
  ["工程", (row) => routeText(row.steps)],
  ["工程の数", (row) => String(row.steps.length), "number"],
  ["段取り(分)", (row) => row.setupMinutes.toString(), "number"],
  ["加工(分、製品1つあたり)", (row) => row.runMinutes.toString(), "number"],
];

export const routingCalculationColumns = (showCost: boolean): readonly Column<RoutingCalculationRow>[] => [
  ["順", (row) => String(row.sequence), "number"],
  ["工程コード", (row) => row.process.code],
  ["工程", (row) => row.process.name],
  ["社内・外注", (row) => (row.process.isOutsourced ? "外注" : "社内")],
  ["段取り(分)", (row) => row.setupMinutes.toString(), "number"],
  ["加工(分、製品1つあたり)", (row) => row.runMinutes.toString(), "number"],
  ["予定時間(分)", (row) => (row.process.isOutsourced ? "" : row.plannedMinutes.toString()), "number"],
  ["日数", (row) => String(row.plannedDays), "number"],
  ["開始", (row) => row.plannedStart.replaceAll("-", "/")],
  ["終了", (row) => row.plannedEnd.replaceAll("-", "/")],
  ...(showCost
    ? ([["加工費", (row) => row.cost.toString(), "number"]] as const satisfies readonly Column<RoutingCalculationRow>[])
    : []),
  ["作業の注意点", (row) => row.notes],
];
