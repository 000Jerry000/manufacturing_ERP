import { StatTiles } from "@/components/common/stat-tiles";
import { amountOf, grossMarginChart, salesRanking, yearOverYearChart } from "@/features/reports/chart-data";
import { monthTick, percentText, yen } from "@/features/reports/display";
import { salesByCustomer, salesByMonth, salesByProduct, salesByYear } from "@/features/reports/queries";
import { type ReportChart, ReportCharts } from "@/features/reports/report-charts";
import { type ReportContext, ReportTable } from "@/features/reports/report-page";
import { comparableTotal, growthOf, salesYearOverYear } from "@/features/reports/trade-queries";
import { getCompanySetting } from "@/features/settings/service";
import { marginOf, sum } from "@/lib/money";

/** 月・年度・得意先・製品ごとの売上。経営分析と、売上の画面の両方で使う */
export async function SalesReport({ context }: { context: ReportContext }) {
  const { range, permissions } = context;
  const { fiscalYearStartMonth } = await getCompanySetting();
  const [months, comparison, years, customers, products] = await Promise.all([
    salesByMonth(range),
    salesYearOverYear(range),
    salesByYear(fiscalYearStartMonth),
    salesByCustomer(range),
    salesByProduct(range),
  ]);
  const showCost = permissions.has("costs.view");
  const total = sum(months.map((row) => row.amount));
  const margin = marginOf(total, sum(months.map((row) => row.cost)));
  const comparable = comparableTotal(comparison);
  const growth = growthOf(comparable);
  const charts: (ReportChart | false)[] = [
    yearOverYearChart(comparison),
    showCost && {
      type: "columns",
      title: "月別の売上高と粗利",
      description: "このシステムで計上した分。使い始める前の売上は含みません",
      unit: "円",
      series: [
        { key: "amount", label: "売上高" },
        { key: "profit", label: "粗利" },
      ],
      data: months.map((row) => ({
        label: monthTick(row.month),
        amount: amountOf(row.amount),
        profit: amountOf(row.amount.sub(row.cost)),
      })),
    },
    salesRanking(customers, "得意先"),
    salesRanking(products, "製品"),
    showCost && grossMarginChart(months),
  ];

  return (
    <>
      <StatTiles
        stats={[
          { label: "売上高", value: yen(total) },
          {
            label: "前年同期からの増減",
            value: percentText(Number(growth) > 0 ? `+${growth}` : growth),
            note: growth
              ? `導入前を含み今月を除く ${yen(comparable.amount)}、前年 ${yen(comparable.previousAmount)}`
              : "比べられる前年の売上がありません",
          },
          showCost && { label: "粗利", value: yen(margin.profit), note: `粗利率 ${margin.rate}` },
          { label: "返品・値引", value: yen(sum(months.map((row) => row.adjustments))), note: "売上高に含めています" },
        ]}
      />
      <ReportCharts charts={charts.filter((chart) => !!chart)} />
      <div className="grid gap-4">
        <ReportTable table="sales-by-month" rows={months} context={context} />
        <ReportTable table="sales-year-over-year" rows={comparison} context={context} />
        <ReportTable table="sales-by-year" rows={years} context={context} />
        <ReportTable table="sales-by-customer" rows={customers} context={context} />
        <ReportTable table="sales-by-product" rows={products} context={context} />
      </div>
    </>
  );
}
