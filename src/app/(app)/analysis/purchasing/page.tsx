import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick, yen } from "@/features/reports/display";
import { openPurchaseAmount, percentOf, purchasesByMonth, purchasesBySupplier } from "@/features/reports/queries";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { sum } from "@/lib/money";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "購買の分析" };

export default async function PurchasingReportPage({ searchParams }: PageProps<"/analysis/purchasing">) {
  const context = await loadAnalysisContext("purchasing", await searchParams);
  const [months, suppliers, openAmount] = await Promise.all([
    purchasesByMonth(context.range),
    purchasesBySupplier(context.range),
    openPurchaseAmount(),
  ]);
  const count = (key: "lines" | "onTime") => suppliers.reduce((total, row) => total + row[key], 0);
  const onTime = percentOf(count("onTime"), count("lines"));

  return (
    <AnalysisPage analysis="purchasing" context={context} description="入荷した材料と外注の金額、仕入先の納期の状況を確認します。金額は税抜で、返品した分を引いています。">
      <StatTiles
        stats={[
          {
            label: "仕入高",
            value: yen(sum(months.map((row) => row.amount))),
            note: `入荷 ${months.reduce((total, row) => total + row.count, 0)}件`,
          },
          {
            label: "仕入先の納期遵守率",
            value: onTime ? `${onTime}%` : "–",
            note: `入荷した明細 ${count("lines")}件のうち ${count("onTime")}件が納期内`,
          },
          { label: "発注残高(現在)", value: yen(openAmount), href: hrefIf(context.permissions, "purchaseOrders.view", "/purchase-orders?status=ORDERED") },
        ]}
      />
      <div className="mb-4">
        <SectionCard title="月別の仕入高" description="入荷した月で集計し、仕入先への返品は返品した月から引く">
          <ColumnChart
            title="月別の仕入高"
            unit="円"
            series={[{ key: "amount", label: "仕入高" }]}
            data={months.map((row) => ({ label: monthTick(row.month), amount: row.amount.toNumber() }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4">
        <ReportTable table="purchases-by-supplier" rows={suppliers} context={context} />
        <ReportTable table="purchases-by-month" rows={months} context={context} />
      </div>
    </AnalysisPage>
  );
}
