import { z } from "zod";
import { REPORTS, type ReportTableDefinition } from "@/features/reports/definition";
import { periodParams, rangeOf } from "@/features/reports/period";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

const tableKey = z.enum(Object.keys(REPORT_TABLES) as [ReportTableKey, ...ReportTableKey[]]);

/** どの表を出力できるかは、表ごとの分析の権限(REPORTS)で決まる */
const PERMISSIONS = ["reports.view", "sales.view", "costs.view", "attendance.view", "inspections.view"] as const;

export const GET = authorizedRoute([...PERMISSIONS], async (context, request) => {
  const params = searchParamsOf(request);
  const key = tableKey.safeParse(params.table);
  if (!key.success) return new Response("対象の表が見つかりません", { status: 404 });
  const definition = REPORT_TABLES[key.data] as unknown as ReportTableDefinition<unknown>;
  const { permissions } = context.actor;
  if (!REPORTS[definition.report].allowed(permissions)) {
    return new Response("この操作を行う権限がありません", { status: 403 });
  }
  const { fiscalYearStartMonth } = await getCompanySetting();
  return exportTable(context, request, {
    entityType: "report",
    title: definition.title,
    columns: definition.columns(permissions),
    rows: await definition.load(rangeOf(periodParams.parse(params).period, fiscalYearStartMonth)),
  });
});
