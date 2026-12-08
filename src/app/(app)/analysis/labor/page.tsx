import type { Metadata } from "next";
import { ColumnChart, LevelChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { employeeEfficiencyChart } from "@/features/reports/chart-data";
import { monthTick, percentText, yen } from "@/features/reports/display";
import { laborByGroup, laborByMonth, plannedHoursByOrder, plannedHoursByProcess } from "@/features/reports/operations";
import { percentOf } from "@/features/reports/queries";
import { ChartCard } from "@/features/reports/report-charts";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { getSystemSetting } from "@/features/settings/service";
import { addTotals, efficiencyOf, hoursOf, hoursText } from "@/features/work-logs/summary";
import { sum, toDecimal } from "@/lib/money";

export const metadata: Metadata = { title: "労務の分析" };

export default async function LaborAnalysisPage({ searchParams }: PageProps<"/analysis/labor">) {
  const context = await loadAnalysisContext("labor", await searchParams);
  const { range } = context;
  const [
    { efficiencyAlertRate },
    months,
    departments,
    employees,
    processes,
    products,
    plannedProcesses,
    plannedOrders,
  ] = await Promise.all([
    getSystemSetting(),
    laborByMonth(range),
    laborByGroup("DEPARTMENT")(range),
    laborByGroup("EMPLOYEE")(range),
    laborByGroup("PROCESS")(range),
    laborByGroup("PRODUCT")(range),
    plannedHoursByProcess(range),
    plannedHoursByOrder(range),
  ]);
  const total = addTotals(months);
  const attended = months.reduce((minutes, row) => minutes + row.attendedMinutes, 0);
  const planned = sum(plannedOrders.map((row) => row.planned));
  const actual = sum(plannedOrders.map((row) => row.actual));
  const numberOrNull = (value: string) => (value ? Number(value) : null);

  return (
    <AnalysisPage
      analysis="labor"
      context={context}
      description="作業実績から、作業時間、能率、時間外、労務費を集計します。日ごとと週ごとの集計は、作業実績の画面で見られます。"
    >
      <StatTiles
        stats={[
          {
            label: "作業時間",
            value: hoursText(total.minutes),
            note: `うち時間外 ${hoursText(total.overtime)}(${percentText(percentOf(total.overtime, total.minutes))})`,
          },
          {
            label: "能率",
            value: percentText(efficiencyOf(total)),
            note: `標準時間 ${hoursText(total.standard)} ÷ 作業時間`,
          },
          {
            label: "予定に対する実績",
            value: percentText(percentOf(actual, planned)),
            note: `完成した製造 ${plannedOrders.length}件: 予定 ${hoursText(planned)}、実績 ${hoursText(actual)}`,
          },
          {
            label: "労務費",
            value: yen(total.labor),
            note:
              total.minutes > 0 &&
              `1時間あたり ${yen(total.labor.mul(60).div(total.minutes))}、直接作業率 ${percentText(percentOf(total.minutes, attended))}`,
          },
        ]}
      />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <SectionCard title="月別の作業時間" description="所定の勤務時間の内と外">
          <ColumnChart
            title="月別の作業時間"
            unit="時間"
            stacked
            series={[
              { key: "regular", label: "所定の時間内" },
              { key: "overtime", label: "時間外" },
            ]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              regular: Number(hoursOf(row.minutes - row.overtime)),
              overtime: Number(hoursOf(row.overtime)),
            }))}
          />
        </SectionCard>
        <SectionCard title="能率と直接作業率" description="能率は標準時間 ÷ 作業時間、直接作業率は作業時間 ÷ 勤務時間">
          <LevelChart
            title="能率と直接作業率"
            unit="%"
            limits={[{ value: 100, label: "標準どおり" }]}
            fromZero
            series={[
              { key: "efficiency", label: "能率" },
              { key: "direct", label: "直接作業率" },
            ]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              efficiency: numberOrNull(efficiencyOf(row)),
              direct: numberOrNull(percentOf(row.minutes, row.attendedMinutes)),
            }))}
          />
        </SectionCard>
        <ChartCard chart={employeeEfficiencyChart(employees)} />
        <SectionCard title="工程別の労務費">
          <RankedBars
            empty="この期間の作業実績はありません。"
            bars={processes
              .toSorted((a, b) => b.labor.comparedTo(a.labor))
              .map((row) => ({ key: row.id, label: row.name, value: row.labor.toNumber(), display: yen(row.labor) }))}
          />
        </SectionCard>
        <SectionCard title="工程別の能率" description="100%より低い工程は、標準時間より長くかかっています">
          <RankedBars
            max={100}
            empty="この期間の作業実績はありません。"
            bars={processes.map((row) => {
              const rate = toDecimal(efficiencyOf(row) || 0);
              return { key: row.id, label: row.name, value: rate.toNumber(), display: `${rate}%`, alert: rate.lt(efficiencyAlertRate) };
            })}
          />
        </SectionCard>
      </div>
      <div className="grid gap-5">
        <ReportTable table="labor-by-month" rows={months} context={context} />
        <ReportTable table="labor-by-department" rows={departments} context={context} />
        <ReportTable table="labor-by-employee" rows={employees} context={context} />
        <ReportTable table="labor-by-process" rows={processes} context={context} />
        <ReportTable table="labor-by-product" rows={products} context={context} />
        <ReportTable table="planned-hours-by-process" rows={plannedProcesses} context={context} />
        <ReportTable table="planned-hours-by-order" rows={plannedOrders} context={context} />
      </div>
    </AnalysisPage>
  );
}
