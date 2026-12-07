import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick, yen } from "@/features/reports/display";
import { previousRange, salesByCustomer, salesByMonth, salesByProduct } from "@/features/reports/queries";
import { ReportPage, ReportTable, loadReportContext } from "@/features/reports/report-page";
import { marginOf, sum } from "@/lib/money";

export const metadata: Metadata = { title: "売上の分析" };

export default async function SalesReportPage({ searchParams }: PageProps<"/reports">) {
  const context = await loadReportContext("sales", await searchParams);
  const { range, permissions } = context;
  const [months, previous, customers, products] = await Promise.all([
    salesByMonth(range),
    salesByMonth(previousRange(range)),
    salesByCustomer(range),
    salesByProduct(range),
  ]);
  const showCost = permissions.has("costs.view");
  const total = sum(months.map((row) => row.amount));
  const before = sum(previous.map((row) => row.amount));
  const margin = marginOf(total, sum(months.map((row) => row.cost)));
  const growth = before.isZero() ? null : total.sub(before).mul(100).div(before).toDecimalPlaces(1);

  return (
    <ReportPage report="sales" context={context} description="計上した売上を、月・得意先・製品ごとに集計します。金額は税抜です。">
      <StatTiles
        stats={[
          {
            label: "売上高",
            value: yen(total),
            note: growth ? `直前の同じ長さの期間より ${growth.gt(0) ? "+" : ""}${growth}%` : "直前の期間の売上はありません",
          },
          showCost && { label: "粗利", value: yen(margin.profit), note: "売上高から売上原価を引いた金額" },
          showCost && { label: "粗利率", value: margin.rate },
          { label: "返品・値引", value: yen(sum(months.map((row) => row.adjustments))), note: "売上高に含めています" },
        ]}
      />
      <div className="mb-5">
        <SectionCard title={showCost ? "月別の売上高と粗利" : "月別の売上高"}>
          <ColumnChart
            title={showCost ? "月別の売上高と粗利" : "月別の売上高"}
            unit="円"
            series={[{ key: "amount", label: "売上高" }, ...(showCost ? [{ key: "profit", label: "粗利" }] : [])]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              amount: row.amount.toNumber(),
              ...(showCost && { profit: row.amount.sub(row.cost).round().toNumber() }),
            }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-5">
        <ReportTable table="sales-by-month" rows={months} context={context} />
        <ReportTable table="sales-by-customer" rows={customers} context={context} />
        <ReportTable table="sales-by-product" rows={products} context={context} />
      </div>
    </ReportPage>
  );
}
