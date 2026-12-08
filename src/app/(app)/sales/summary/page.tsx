import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { PeriodFilter, loadAnalysisContext } from "@/features/reports/report-page";
import { SalesReport } from "@/features/reports/sales-report";
import { SalesNav } from "@/features/sales/sales-nav";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "売上の集計" };

/** 経営分析を見る権限がない営業も、担当する得意先や製品の売上を確認できるようにする */
export default async function SalesSummaryPage({ searchParams }: PageProps<"/sales/summary">) {
  await requirePermission("sales.view");
  const context = await loadAnalysisContext("sales", await searchParams);
  return (
    <>
      <PageHeader
        title="売上の集計"
        description="計上した売上を、月・年度・得意先・製品ごとに集計します。金額は税抜です。"
      trail={[{ label: "売上", href: "/sales" }]}
        />
      <SalesNav current="/sales/summary" />
      <PeriodFilter pathname="/sales/summary" context={context} />
      <SalesReport context={context} />
    </>
  );
}
