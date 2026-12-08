import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { efficiencyChart } from "@/features/reports/chart-data";
import { monthTick } from "@/features/reports/display";
import { defectRateOf, defectsByType, percentOf, productionByMonth, productionByProcess } from "@/features/reports/queries";
import { ChartCard } from "@/features/reports/report-charts";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { efficiencyByMonth } from "@/features/reports/supply-queries";
import { efficiencyOf } from "@/features/work-logs/summary";
import { formatCount, formatDecimal } from "@/lib/format";
import { sum } from "@/lib/money";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "生産の分析" };

export default async function ProductionReportPage({ searchParams }: PageProps<"/analysis/production">) {
  const context = await loadAnalysisContext("production", await searchParams);
  const [months, efficiency, processes, defects] = await Promise.all([
    productionByMonth(context.range),
    efficiencyByMonth(context.range),
    productionByProcess(context.range),
    defectsByType(context.range),
  ]);
  const count = (key: "completed" | "onTime" | "minutes") => months.reduce((total, row) => total + row[key], 0);
  const percent = (value: string) => (value ? `${value}%` : "–");
  const defectTotal = sum(months.map((row) => row.defects));
  const processed = sum(months.map((row) => row.processed));
  const standard = sum(efficiency.map((row) => row.standard));

  return (
    <AnalysisPage analysis="production" context={context} description="完成した製造指示の納期、工程の稼働、不良の状況を確認します。">
      <StatTiles
        stats={[
          { label: "完成した製造指示", value: `${formatCount(count("completed"))}件`, href: hrefIf(context.permissions, "productionOrders.view", "/production-orders?status=COMPLETED") },
          {
            label: "納期遵守率",
            value: percent(percentOf(count("onTime"), count("completed"))),
            note: `必要日までに完成 ${formatCount(count("onTime"))}件`,
          },
          {
            label: "不良率",
            value: percent(defectRateOf(defectTotal, processed)),
            note: `不良 ${formatDecimal(defectTotal)} / 延べ加工数 ${formatDecimal(processed)}`,
          },
          {
            label: "能率",
            value: percent(efficiencyOf({ standard, minutes: count("minutes") })),
            note: `標準時間 ÷ 作業時間 ${formatCount(Math.round(count("minutes") / 60))}時間`,
          },
        ]}
      />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <SectionCard title="月別の完成件数" description="必要日までに完成したかどうかの内訳">
          <ColumnChart
            title="月別の完成件数"
            unit="件"
            stacked
            series={[
              { key: "onTime", label: "納期内" },
              { key: "late", label: "納期遅れ" },
            ]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              onTime: row.onTime,
              late: row.completed - row.onTime,
            }))}
          />
        </SectionCard>
        <ChartCard chart={efficiencyChart(efficiency)} />
        <SectionCard title="工程別の稼働率" description="作業実績の時間 ÷ 稼働日の能力">
          <RankedBars
            max={100}
            empty="工程が登録されていません。"
            bars={processes.map((row) => {
              const rate = Number(percentOf(row.minutes, row.capacityMinutes) || 0);
              return { key: row.id, label: row.name, value: rate, display: `${rate}%`, alert: rate > 100 };
            })}
          />
        </SectionCard>
      </div>
      <div className="grid gap-5">
        <ReportTable table="production-by-month" rows={months} context={context} />
        <ReportTable table="efficiency-by-month" rows={efficiency} context={context} />
        <ReportTable table="production-by-process" rows={processes} context={context} />
        <ReportTable table="defects-by-type" rows={defects} context={context} />
      </div>
    </AnalysisPage>
  );
}
