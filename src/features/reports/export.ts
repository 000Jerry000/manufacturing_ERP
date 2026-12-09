import "server-only";
import { type ReportTableDefinition, totalCells } from "@/features/reports/definition";
import { type MonthRange, asOfDate, rangeLabel } from "@/features/reports/period";
import { REPORTS, type ReportDefinition, type ReportSlug, loadReport } from "@/features/reports/reports";
import { REPORT_TABLES } from "@/features/reports/tables";
import { businessToday, formatDate, fromIsoDate } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import { type ExportDocument, prepareTable } from "@/server/export/document";

const todayText = () => formatDate(fromIsoDate(businessToday()));

/** 集計した期間。今月を含むときは、今日までの集計であることを示す */
export function reportConditions(range: MonthRange, scope?: ReportTableDefinition<unknown>["scope"]): string[] {
  if (scope === "NOW") return [`${todayText()}現在`];
  if (scope === "AS_OF") return [`${formatDate(fromIsoDate(asOfDate(range)))}現在`];
  if (scope === "ALL") return [`集計する期間: 全期間(${todayText()}まで)`];
  const isOpen = range.to >= businessToday().slice(0, 7);
  return [`集計する期間: ${rangeLabel(range)}${isOpen ? `(${todayText()}まで)` : ""}`];
}

/** 帳票を 1 つの文書にまとめる。画面では省略した列と行も、すべて含める */
export async function reportDocument(
  slug: ReportSlug,
  range: MonthRange,
  permissions: ReadonlySet<Permission>,
): Promise<ExportDocument> {
  const report: ReportDefinition = REPORTS[slug];
  const { rows, stats } = await loadReport(slug, range, permissions);
  return {
    title: report.title,
    conditions: reportConditions(range, report.asOf ? "AS_OF" : report.isCurrent ? "NOW" : undefined),
    summary: stats.map(({ label, value, note }) => ({ label, value, note })),
    tables: report.tables.map((key) => {
      const definition = REPORT_TABLES[key] as unknown as ReportTableDefinition<unknown>;
      const columns = definition.columns(permissions);
      return prepareTable({
        title: definition.title,
        columns,
        rows: rows[key],
        total: totalCells(definition, columns, rows[key]),
      });
    }),
  };
}
