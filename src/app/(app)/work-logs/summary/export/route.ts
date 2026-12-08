import { canViewLaborCost } from "@/features/items/access";
import {
  SUMMARY_UNITS,
  WORK_GROUPS,
  type WorkDetailRow,
  type WorkGroupRow,
  type WorkPeriodRow,
  groupColumns,
  periodColumn,
  summaryRange,
  summarySchema,
  workByGroup,
  workByPeriod,
  workByPeriodAndGroup,
  workTotalColumns,
} from "@/features/work-logs/summary";
import type { Column } from "@/lib/audit";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

/** table で、期間ごと・内訳ごと・その組み合わせのどれを出力するかを選ぶ */
export const GET = authorizedRoute("workLogs.view", async (context, request) => {
  const raw = searchParamsOf(request);
  const params = summarySchema.parse(raw);
  const { unit, group, department } = params;
  const filter = { ...summaryRange(params), department };
  const showCost = canViewLaborCost(context.actor.permissions);
  const title = `作業時間_${SUMMARY_UNITS[unit]}`;
  if (raw.table === "period") {
    return exportTable(context, request, {
      entityType: "workLog",
      title,
      columns: [periodColumn as Column<WorkPeriodRow>, ...workTotalColumns<WorkPeriodRow>(showCost)],
      rows: await workByPeriod(unit, filter),
      rowKey: null,
    });
  }
  if (raw.table === "group") {
    return exportTable(context, request, {
      entityType: "workLog",
      title: `作業時間_${WORK_GROUPS[group]}ごと`,
      columns: [...groupColumns<WorkGroupRow>(group), ...workTotalColumns<WorkGroupRow>(showCost)],
      rows: await workByGroup(group, filter),
      rowKey: null,
    });
  }
  return exportTable(context, request, {
    entityType: "workLog",
    title: `${title}_${WORK_GROUPS[group]}ごと`,
    columns: [
      periodColumn as Column<WorkDetailRow>,
      ...groupColumns<WorkDetailRow>(group),
      ...workTotalColumns<WorkDetailRow>(showCost),
    ],
    rows: await workByPeriodAndGroup(params),
    rowKey: null,
  });
});
