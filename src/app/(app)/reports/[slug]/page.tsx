import { FileSpreadsheet, FileText } from "lucide-react";
import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { StatTiles } from "@/components/common/stat-tiles";
import { Button } from "@/components/ui/button";
import { periodQuery } from "@/features/reports/period";
import { ReportCharts } from "@/features/reports/report-charts";
import { AsOfFilter, PeriodFilter, ReportTable, loadPeriod } from "@/features/reports/report-page";
import { REPORTS, type ReportDefinition, isReportSlug, loadReport } from "@/features/reports/reports";
import { businessToday, formatDate, fromIsoDate } from "@/lib/format";
import { requireUser } from "@/server/auth/session";

export async function generateMetadata({ params }: PageProps<"/reports/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: isReportSlug(slug) ? REPORTS[slug].title : "帳票" };
}

export default async function ReportDetailPage({ params, searchParams }: PageProps<"/reports/[slug]">) {
  const { permissions } = await requireUser();
  const { slug } = await params;
  if (!isReportSlug(slug)) notFound();
  const report: ReportDefinition = REPORTS[slug];
  if (!report.allowed(permissions)) forbidden();

  const context = { permissions, ...(await loadPeriod(await searchParams)) };
  const { rows, stats, charts } = await loadReport(slug, context.range, permissions);
  const exportHref = `/reports/${slug}/export?${report.isCurrent ? "" : `${periodQuery(context)}&`}format=`;

  return (
    <>
      <PageHeader
        title={report.title}
        description={report.description}
        trail={[{ label: "帳票", href: "/reports" }]}
        actions={
          <>
            <Button variant="outline" asChild>
              <a href={`${exportHref}xlsx`} download>
                <FileSpreadsheet />
                まとめてExcel出力
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href={`${exportHref}pdf`} target="_blank" rel="noopener">
                <FileText />
                まとめてPDF出力
              </a>
            </Button>
          </>
        }
      />
      {report.asOf ? (
        <AsOfFilter pathname={`/reports/${slug}`} context={context} />
      ) : report.isCurrent ? (
        <p className="mb-4 text-sm text-muted-foreground tabular-nums">{formatDate(fromIsoDate(businessToday()))}現在</p>
      ) : (
        <PeriodFilter pathname={`/reports/${slug}`} context={context} />
      )}
      <StatTiles stats={stats} />
      <ReportCharts charts={charts} />
      <div className="grid gap-4">
        {report.tables.map((key) => (
          <ReportTable key={key} table={key} rows={rows[key]} context={context} />
        ))}
      </div>
    </>
  );
}
