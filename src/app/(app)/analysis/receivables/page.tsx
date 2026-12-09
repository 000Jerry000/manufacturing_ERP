import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { listReceivables } from "@/features/invoices/queries";
import { yen } from "@/features/reports/display";
import { AGING_BUCKETS, receivableAging } from "@/features/reports/queries";
import { asOfDate } from "@/features/reports/period";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { sum } from "@/lib/money";
import { hrefIf } from "@/lib/permissions";

export const metadata: Metadata = { title: "売掛金の分析" };

export default async function ReceivableReportPage({ searchParams }: PageProps<"/analysis/receivables">) {
  const context = await loadAnalysisContext("receivables", await searchParams);
  const asOf = asOfDate(context.range);
  const [rows, receivables] = await Promise.all([receivableAging(asOf), listReceivables()]);
  const buckets = AGING_BUCKETS.map((label, index) => ({
    label,
    amount: sum(rows.map((row) => row.buckets[index]!)),
  }));
  const overdue = sum(buckets.slice(1).map((bucket) => bucket.amount));

  return (
    <AnalysisPage
      analysis="receivables"
      context={context}
      asOf
      description="基準日に入金が残っていた請求を、支払期日からの日数で分けて確認します。過去の月末の残高も確かめられます。金額は税込です。"
    >
      <StatTiles
        stats={[
          {
            label: "未回収の請求",
            value: yen(sum(rows.map((row) => row.total))),
            note: `${rows.length}社`,
            href: hrefIf(context.permissions, "invoices.view", "/invoices?status=OPEN"),
          },
          {
            label: "うち期日を過ぎた金額",
            value: yen(overdue),
            note: `${rows.filter((row) => row.total.gt(row.buckets[0]!)).length}社`,
            href: hrefIf(context.permissions, "invoices.view", "/invoices?status=OVERDUE"),
            alert: overdue.gt(0),
          },
          {
            label: "まだ消し込んでいない入金(現在)",
            value: yen(sum(receivables.map((row) => row.unapplied))),
            note: "請求に充てると、未回収の請求が減ります",
          },
        ]}
      />
      <div className="mb-4">
        <SectionCard title="支払期日からの日数" description="未回収の請求の金額">
          <ColumnChart
            title="支払期日からの日数ごとの未回収額"
            unit="円"
            series={[{ key: "amount", label: "未回収額" }]}
            data={buckets.map((row) => ({ label: row.label, amount: row.amount.toNumber() }))}
          />
        </SectionCard>
      </div>
      <ReportTable table="receivable-aging" rows={rows} context={context} />
    </AnalysisPage>
  );
}
