import type { Metadata } from "next";
import { TrendChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick, yen } from "@/features/reports/display";
import {
  SLOW_MOVING_DAYS,
  percentOf,
  slowMovingStock,
  stockByItem,
  stockValue,
  stockValueTrend,
} from "@/features/reports/queries";
import { ReportPage, ReportTable, loadReportContext } from "@/features/reports/report-page";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "在庫の分析" };

const TOP_ITEMS = 10;

export default async function InventoryReportPage({ searchParams }: PageProps<"/reports/inventory">) {
  const context = await loadReportContext("inventory", await searchParams);
  const [items, slow] = await Promise.all([stockByItem(), slowMovingStock()]);
  const total = stockValue(items);
  const trend = await stockValueTrend(context.range, total);
  const slowValue = stockValue(slow);
  const slowShare = percentOf(slowValue, total);

  return (
    <ReportPage report="inventory" context={context} description="在庫金額の推移と、長く動いていない在庫を確認します。金額は移動平均による評価額です。">
      <StatTiles
        stats={[
          { label: "在庫金額(現在)", value: yen(total), note: `${items.length}品目`, href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED") },
          {
            label: "うち材料",
            value: yen(stockValue(items, "MATERIAL")),
            href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED&type=MATERIAL"),
          },
          { label: "うち製品", value: yen(stockValue(items, "PRODUCT")), href: hrefIf(context.permissions, "inventory.view", "/inventory?status=STOCKED&type=PRODUCT") },
          {
            label: `滞留在庫(${SLOW_MOVING_DAYS}日以上出庫なし)`,
            value: yen(slowValue),
            note: `${slow.length}品目${slowShare && ` / 在庫金額の ${slowShare}%`}`,
          },
        ]}
      />
      <div className="mb-5 grid items-start gap-5 xl:grid-cols-2">
        <SectionCard title="在庫金額の推移" description="各月末の金額。今月は現在の金額">
          <TrendChart
            title="在庫金額の推移"
            unit="円"
            series={[{ key: "value", label: "在庫金額" }]}
            data={trend.map((row) => ({ label: monthTick(row.month), value: row.value.toNumber() }))}
          />
        </SectionCard>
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
      <div className="grid gap-5">
        <ReportTable table="slow-moving-stock" rows={slow} context={context} />
        <ReportTable table="stock-by-item" rows={items} context={context} />
      </div>
    </ReportPage>
  );
}
