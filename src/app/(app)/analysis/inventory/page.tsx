import type { Metadata } from "next";
import { TrendChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { materialRanking, materialUsageChart, turnoverChart } from "@/features/reports/chart-data";
import { monthTick, yen } from "@/features/reports/display";
import {
  percentOf,
  slowMovingStock,
  stockByItem,
  stockValue,
  stockValueTrend,
} from "@/features/reports/queries";
import { ChartCard } from "@/features/reports/report-charts";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import {
  materialUsageByItem,
  materialUsageByMonth,
  stockTurnover,
  turnoverOfPeriod,
} from "@/features/reports/supply-queries";
import { getSystemSetting } from "@/features/settings/service";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "在庫の分析" };

const TOP_ITEMS = 10;

export default async function InventoryReportPage({ searchParams }: PageProps<"/analysis/inventory">) {
  const context = await loadAnalysisContext("inventory", await searchParams);
  const { range } = context;
  const [{ slowMovingDays }, items, slow, turnover, usage, materials] = await Promise.all([
    getSystemSetting(),
    stockByItem(),
    slowMovingStock(),
    stockTurnover(range),
    materialUsageByMonth(range),
    materialUsageByItem(range),
  ]);
  const turnoverText = (side: "material" | "product") => {
    const value = turnoverOfPeriod(turnover.map((row) => row[side]));
    return value ? `期間中の回転率 ${value}回` : undefined;
  };
  const total = stockValue(items);
  const trend = await stockValueTrend(range, total);
  const slowValue = stockValue(slow);
  const slowShare = percentOf(slowValue, total);

  return (
    <AnalysisPage analysis="inventory" context={context} description="在庫金額の推移と回転率、材料の使用、長く動いていない在庫を確認します。金額は移動平均による評価額です。">
      <StatTiles
        stats={[
          { label: "在庫金額(現在)", value: yen(total), note: `${items.length}品目`, href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED") },
          {
            label: "うち材料",
            value: yen(stockValue(items, "MATERIAL")),
            note: turnoverText("material"),
            href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED&type=MATERIAL"),
          },
          {
            label: "うち製品",
            value: yen(stockValue(items, "PRODUCT")),
            note: turnoverText("product"),
            href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED&type=PRODUCT"),
          },
          {
            label: `滞留在庫(${slowMovingDays}日以上出庫なし)`,
            value: yen(slowValue),
            note: `${slow.length}品目${slowShare && ` / 在庫金額の ${slowShare}%`}`,
          },
        ]}
      />
      <div className="mb-4 grid items-start gap-4 xl:grid-cols-2">
        <SectionCard title="在庫金額の推移" description="各月末の金額。今月は現在の金額">
          <TrendChart
            title="在庫金額の推移"
            unit="円"
            series={[{ key: "value", label: "在庫金額" }]}
            data={trend.map((row) => ({ label: monthTick(row.month), value: row.value.toNumber() }))}
          />
        </SectionCard>
        <ChartCard chart={turnoverChart(turnover)} />
        <ChartCard chart={materialUsageChart(usage)} />
        <ChartCard chart={materialRanking(materials)} />
        <SectionCard title="在庫金額の多い品目" description={`上位${TOP_ITEMS}品目`}>
          <RankedBars
            empty="在庫はありません。"
            bars={items.slice(0, TOP_ITEMS).map((row) => ({
              key: row.itemId,
              label: `${row.code} ${row.name}`,
              value: row.value.toNumber(),
              display: yen(row.value),
              href: hrefIf(context.permissions, "inventory.view", `/inventory/${row.itemId}`),
            }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4">
        <ReportTable table="stock-turnover" rows={turnover} context={context} />
        <ReportTable table="material-usage-by-month" rows={usage} context={context} />
        <ReportTable table="material-usage-by-item" rows={materials} context={context} />
        <ReportTable table="slow-moving-stock" rows={slow} context={context} />
        <ReportTable table="stock-by-item" rows={items} context={context} />
      </div>
    </AnalysisPage>
  );
}
