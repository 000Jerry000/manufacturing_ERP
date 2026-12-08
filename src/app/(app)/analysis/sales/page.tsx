import type { Metadata } from "next";
import { AnalysisPage, loadAnalysisContext } from "@/features/reports/report-page";
import { SalesReport } from "@/features/reports/sales-report";

export const metadata: Metadata = { title: "売上の分析" };

export default async function SalesReportPage({ searchParams }: PageProps<"/analysis/sales">) {
  const context = await loadAnalysisContext("sales", await searchParams);
  return (
    <AnalysisPage
      analysis="sales"
      context={context}
      description="計上した売上を、月・年度・得意先・製品ごとに集計します。金額は税抜です。"
    >
      <SalesReport context={context} />
    </AnalysisPage>
  );
}
