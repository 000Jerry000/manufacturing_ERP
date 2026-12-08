import type { Metadata } from "next";
import { ColumnChart, LevelChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick, percentText, yen } from "@/features/reports/display";
import { costsByElement, costsByMonth, costsByProduct, largestVariances } from "@/features/reports/operations";
import { percentOf } from "@/features/reports/queries";
import { ReportPage, ReportTable, loadReportContext } from "@/features/reports/report-page";
import { formatCount } from "@/lib/format";
import { sum } from "@/lib/money";

export const metadata: Metadata = { title: "原価の分析" };

export default async function CostAnalysisPage({ searchParams }: PageProps<"/analysis/costs">) {
  const context = await loadReportContext("costs", await searchParams, "costs.view");
  const { range } = context;
  const [months, elements, products, variances] = await Promise.all([
    costsByMonth(range),
    costsByElement(range),
    costsByProduct(range),
    largestVariances(range),
  ]);
  const totalOf = (key: "planned" | "actual" | "sales" | "profit") => sum(months.map((row) => row[key]));
  const [planned, actual, sales, profit] = [totalOf("planned"), totalOf("actual"), totalOf("sales"), totalOf("profit")];
  const orders = months.reduce((total, row) => total + row.orders, 0);
  const variance = actual.sub(planned);
  const rate = (row: (typeof months)[number]) => percentOf(row.profit, row.sales);

  return (
    <ReportPage
      report="costs"
      context={context}
      description="期間内に完成した製造の、見込みと実際の原価を比べます。実際原価は、完成のときに確定した金額です。"
    >
      <StatTiles
        stats={[
          { label: "実際原価", value: yen(actual), note: `完成した製造 ${formatCount(orders)}件`, href: "/costs" },
          {
            label: "見込みとの差異",
            value: `${variance.gt(0) ? "+" : ""}${yen(variance)}`,
            note: `見込み ${yen(planned)}に対して ${percentText(percentOf(variance, planned))}`,
            alert: variance.gt(0),
          },
          {
            label: "粗利",
            value: yen(profit),
            note: `販売金額 ${yen(sales)}${months.some((row) => row.hasEstimate) ? "(標準販売単価による分を含む)" : ""}`,
          },
          { label: "粗利率", value: percentText(percentOf(profit, sales)), note: "粗利 ÷ 販売金額" },
        ]}
      />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <SectionCard title="見込みと実際の原価" description="完成した月ごとの合計">
          <ColumnChart
            title="見込みと実際の原価"
            unit="円"
            series={[
              { key: "planned", label: "見込み" },
              { key: "actual", label: "実際" },
            ]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              planned: row.planned.toNumber(),
              actual: row.actual.toNumber(),
            }))}
          />
        </SectionCard>
        <SectionCard title="粗利率の推移" description="完成した月ごとの、粗利 ÷ 販売金額">
          <LevelChart
            title="粗利率の推移"
            unit="%"
            fromZero
            series={[{ key: "margin", label: "粗利率" }]}
            data={months.map((row) => ({ label: monthTick(row.month), margin: rate(row) ? Number(rate(row)) : null }))}
          />
        </SectionCard>
        <SectionCard title="費目の構成" description="実際原価に占める割合">
          <RankedBars
            empty="この期間に完成した製造はありません。"
            bars={elements
              .filter((row) => row.actual.gt(0))
              .map((row) => ({
                key: row.key,
                label: row.name,
                value: row.actual.toNumber(),
                display: `${percentText(row.share)}`,
              }))}
          />
        </SectionCard>
        <SectionCard title="原価の大きい製品" description="実際原価の大きい順に8件">
          <RankedBars
            empty="この期間に完成した製造はありません。"
            bars={products.slice(0, 8).map((row) => ({
              key: row.id,
              label: row.name,
              value: row.actual.toNumber(),
              display: yen(row.actual),
              href: `/costs/products/${row.id}`,
            }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-5">
        <ReportTable table="costs-by-month" rows={months} context={context} />
        <ReportTable table="costs-by-element" rows={elements} context={context} />
        <ReportTable table="costs-by-product" rows={products} context={context} />
        <ReportTable table="cost-variances" rows={variances} context={context} />
      </div>
    </ReportPage>
  );
}
