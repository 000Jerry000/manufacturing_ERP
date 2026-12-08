import type { Metadata } from "next";
import { ColumnChart, LevelChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { countOpenDefects } from "@/features/defect-reports/queries";
import { monthTick, percentText } from "@/features/reports/display";
import {
  defectsByCategory,
  qualityByItem,
  qualityByMonth,
  qualityBySupplier,
  qualityByType,
} from "@/features/reports/operations";
import { defectRateOf, percentOf } from "@/features/reports/queries";
import { ReportPage, ReportTable, loadReportContext } from "@/features/reports/report-page";
import { formatCount, formatDecimal } from "@/lib/format";
import { sum } from "@/lib/money";

export const metadata: Metadata = { title: "品質の分析" };

export default async function QualityAnalysisPage({ searchParams }: PageProps<"/analysis/quality">) {
  const context = await loadReportContext("quality", await searchParams, "inspections.view");
  const { range } = context;
  const [months, types, categories, items, suppliers, open] = await Promise.all([
    qualityByMonth(range),
    qualityByType(range),
    defectsByCategory(range),
    qualityByItem(range),
    qualityBySupplier(range),
    countOpenDefects(),
  ]);
  const countOf = (key: "lots" | "passed" | "special" | "failed" | "reports") =>
    months.reduce((total, row) => total + row[key], 0);
  const quantity = sum(months.map((row) => row.quantity));
  const defects = sum(months.map((row) => row.defects));

  return (
    <ReportPage
      report="quality"
      context={context}
      description="承認した検査の結果と、不良の内訳、不適合への対応を確認します。"
    >
      <StatTiles
        stats={[
          {
            label: "検査の合格率",
            value: percentText(percentOf(countOf("passed"), countOf("lots"))),
            note: `検査 ${formatCount(countOf("lots"))}件のうち、不合格 ${formatCount(countOf("failed"))}件、特別採用 ${formatCount(countOf("special"))}件`,
            href: "/inspections?status=APPROVED",
          },
          {
            label: "検査での不良率",
            value: percentText(defectRateOf(defects, quantity)),
            note: `不合格 ${formatDecimal(defects)} / 検査数 ${formatDecimal(quantity)}`,
          },
          {
            label: "未完了の不適合",
            value: `${formatCount(open.reports)}件`,
            note: `この期間の報告 ${formatCount(countOf("reports"))}件`,
            href: "/defect-reports?status=ACTIVE",
          },
          {
            label: "期限を過ぎた対策",
            value: `${formatCount(open.overdue)}件`,
            note: `効果の確認待ち ${formatCount(open.waiting)}件`,
            href: "/defect-reports/actions?state=OVERDUE",
            alert: open.overdue > 0,
          },
        ]}
      />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <SectionCard title="検査での不良率の推移" description="不合格数 ÷ 検査数">
          <LevelChart
            title="検査での不良率の推移"
            unit="%"
            fromZero
            series={[{ key: "rate", label: "不良率" }]}
            data={months.map((row) => {
              const rate = defectRateOf(row.defects, row.quantity);
              return { label: monthTick(row.month), rate: rate ? Number(rate) : null };
            })}
          />
        </SectionCard>
        <SectionCard title="検査の判定" description="承認した検査の件数">
          <ColumnChart
            title="検査の判定"
            unit="件"
            stacked
            series={[
              { key: "passed", label: "合格" },
              { key: "special", label: "特別採用" },
              { key: "failed", label: "不合格", isCritical: true },
            ]}
            data={months.map(({ month, passed, special, failed }) => ({
              label: monthTick(month),
              passed,
              special,
              failed,
            }))}
          />
        </SectionCard>
        <SectionCard title="不良の分類" description="作業中と検査で見つけた数の合計">
          <RankedBars
            empty="この期間の不良はありません。"
            bars={categories.map((row) => ({
              key: row.id,
              label: row.name,
              value: row.total.toNumber(),
              display: `${formatDecimal(row.total)}(${percentText(row.share)})`,
            }))}
          />
        </SectionCard>
        <SectionCard title="不良率の高い品目" description="検査での不良率が高い順に8件">
          <RankedBars
            empty="この期間の不合格はありません。"
            bars={items
              .filter((row) => row.defects.gt(0))
              .slice(0, 8)
              .map((row) => {
                const rate = defectRateOf(row.defects, row.quantity);
                return {
                  key: row.id,
                  label: `${row.code} ${row.name}`,
                  value: Number(rate),
                  display: percentText(rate),
                  href: `/inspections?q=${encodeURIComponent(row.code)}`,
                };
              })}
          />
        </SectionCard>
      </div>
      <div className="grid gap-5">
        <ReportTable table="quality-by-month" rows={months} context={context} />
        <ReportTable table="quality-by-type" rows={types} context={context} />
        <ReportTable table="quality-by-category" rows={categories} context={context} />
        <ReportTable table="quality-by-item" rows={items} context={context} />
        <ReportTable table="quality-by-supplier" rows={suppliers} context={context} />
      </div>
    </ReportPage>
  );
}
