import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick, yen } from "@/features/reports/display";
import { backlogByCustomer, backlogByDueMonth, backlogLines, ordersByMonth } from "@/features/reports/queries";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { businessToday } from "@/lib/format";
import { sum } from "@/lib/money";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "受注の分析" };

export default async function OrderReportPage({ searchParams }: PageProps<"/analysis/orders">) {
  const context = await loadAnalysisContext("orders", await searchParams);
  const [months, customers, lines] = await Promise.all([
    ordersByMonth(context.range),
    backlogByCustomer(),
    backlogLines(),
  ]);
  const today = businessToday();
  const late = lines.filter((line) => line.dueDate < today);
  const count = months.reduce((total, row) => total + row.count, 0);

  return (
    <AnalysisPage analysis="orders" context={context} description="確定した受注の推移と、まだ出荷していない受注残を確認します。金額は税抜です。">
      <StatTiles
        stats={[
          { label: "受注高", value: yen(sum(months.map((row) => row.amount))), note: `${count}件` },
          {
            label: "受注残高(現在)",
            value: yen(sum(lines.map((line) => line.amount))),
            note: `${new Set(lines.map((line) => line.orderId)).size}件の受注`,
            href: hrefIf(context.permissions, "salesOrders.view", "/sales-orders?status=CONFIRMED"),
          },
          {
            label: "うち納期遅れ(現在)",
            value: yen(sum(late.map((line) => line.amount))),
            note: `${new Set(late.map((line) => line.orderId)).size}件の受注`,
            href: hrefIf(context.permissions, "salesOrders.view", "/sales-orders?status=LATE"),
            alert: late.length > 0,
          },
        ]}
      />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <SectionCard title="月別の受注高" description="受注日の月で集計">
          <ColumnChart
            title="月別の受注高"
            unit="円"
            series={[{ key: "amount", label: "受注高" }]}
            data={months.map((row) => ({ label: monthTick(row.month), amount: row.amount.toNumber() }))}
          />
        </SectionCard>
        <SectionCard title="納期の月ごとの受注残" description="現在の受注残を、納期の月で集計">
          <ColumnChart
            title="納期の月ごとの受注残"
            unit="円"
            series={[{ key: "amount", label: "受注残高" }]}
            data={backlogByDueMonth(lines).map((row) => ({ label: row.label, amount: row.amount.toNumber() }))}
          />
        </SectionCard>
      </div>
      <div className="grid items-start gap-5">
        <ReportTable table="backlog-by-customer" rows={customers} context={context} />
        <ReportTable table="orders-by-month" rows={months} context={context} />
      </div>
    </AnalysisPage>
  );
}
