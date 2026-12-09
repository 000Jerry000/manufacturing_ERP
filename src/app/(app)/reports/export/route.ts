import { z } from "zod";
import { REPORT_PERMISSIONS } from "@/features/reports/access";
import { type ReportTableDefinition, totalCells } from "@/features/reports/definition";
import { reportConditions } from "@/features/reports/export";
import { periodParams, rangeOf } from "@/features/reports/period";
import { canExportTable } from "@/features/reports/reports";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

const tableKey = z.enum(Object.keys(REPORT_TABLES) as [ReportTableKey, ...ReportTableKey[]]);

/** 分析と帳票の表を 1 つ出力する。どの表を出力できるかは、表ごとに確認する */
export const GET = authorizedRoute(REPORT_PERMISSIONS, async (context, request) => {
  const params = searchParamsOf(request);
  const key = tableKey.safeParse(params.table);
  if (!key.success) return new Response("対象の表が見つかりません", { status: 404 });
  const { permissions } = context.actor;
  if (!canExportTable(key.data, permissions)) return new Response("この操作を行う権限がありません", { status: 403 });

  const definition = REPORT_TABLES[key.data] as unknown as ReportTableDefinition<unknown>;
  const { fiscalYearStartMonth } = await getCompanySetting();
  const range = rangeOf(periodParams.parse(params), fiscalYearStartMonth);
  const columns = definition.columns(permissions);
  const rows = await definition.load(range);
  return exportTable(context, request, {
    entityType: "report",
    title: definition.title,
    columns,
    rows,
    rowKey: null,
    total: totalCells(definition, columns, rows),
    conditions: reportConditions(range, definition.scope),
  });
});
