import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { StatTiles } from "@/components/common/stat-tiles";
import { listDefectCategories } from "@/features/categories/queries";
import { actionProgress, isOverdue } from "@/features/defect-reports/columns";
import { DefectNav } from "@/features/defect-reports/defect-nav";
import { DefectReportStatusBadge } from "@/features/defect-reports/defect-status";
import { countOpenDefects, listDefectReports } from "@/features/defect-reports/queries";
import { DEFECT_SOURCE_LABELS, REPORT_STATE_LABELS, defectReportListSchema } from "@/features/defect-reports/schema";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不適合と対策" };

export default async function DefectReportsPage({ searchParams }: PageProps<"/defect-reports">) {
  const { permissions } = await requirePermission("inspections.view");
  const params = defectReportListSchema.parse(await searchParams);
  const [{ total, rows }, counts, categories] = await Promise.all([
    listDefectReports(params),
    countOpenDefects(),
    listDefectCategories(),
  ]);

  return (
    <DataList
      title="不適合と対策"
      description="検査や製造中、得意先からの連絡で見つけた不適合です。原因を調べて対策し、効果を確かめて完了にします。"
      path="/defect-reports"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      create={permissions.has("inspections.edit") && { href: "/defect-reports/new", label: "不適合を報告" }}
      empty="条件に一致する不適合はありません。検索条件を変えてお試しください。"
      rowClassName={(row) => (row.status === "CANCELLED" ? "text-muted-foreground" : undefined)}
      filters={[
        { type: "text", name: "q", label: "番号・品目・取引先・内容" },
        { type: "select", name: "status", label: "状態", options: filterOptionsOf(REPORT_STATE_LABELS) },
        { type: "select", name: "source", label: "見つけた場面", options: filterOptionsOf(DEFECT_SOURCE_LABELS) },
        { type: "select", name: "category", label: "不良の分類", options: recordFilterOptions(categories) },
        { type: "date", name: "from", label: "発生日(から)" },
        { type: "date", name: "to", label: "発生日(まで)" },
      ]}
      columns={[
        {
          label: "不適合番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/defect-reports/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <DefectReportStatusBadge status={row.status} /> },
        { label: "発生日", sortKey: "occurredOn", value: (row) => formatDate(row.occurredOn) },
        { label: "見つけた場面", value: (row) => DEFECT_SOURCE_LABELS[row.source] },
        { label: "品目", className: "max-w-56 truncate", value: (row) => `${row.item.code} ${row.item.name}` },
        { label: "不良の分類", value: (row) => row.defectCategory.name },
        { label: "数量", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
        { label: "内容", className: "max-w-64 truncate", value: (row) => row.description },
        {
          label: "確認済の対策",
          value: (row) => (
            <>
              {actionProgress(row) || "–"}
              {row.status !== "CANCELLED" && row.actions.some(isOverdue) && (
                <span className="block text-xs text-destructive">期限超過あり</span>
              )}
            </>
          ),
        },
      ]}
    >
      <DefectNav current="/defect-reports" />
      <StatTiles
        className="xl:grid-cols-3"
        stats={[
          { label: "未完了の不適合", value: `${counts.reports}件`, href: "/defect-reports?status=ACTIVE" },
          {
            label: "効果の確認を待つ対策",
            value: `${counts.waiting}件`,
            href: "/defect-reports/actions?state=DONE",
          },
          {
            label: "期限を過ぎた対策",
            value: `${counts.overdue}件`,
            href: "/defect-reports/actions?state=OVERDUE",
            alert: counts.overdue > 0,
          },
        ]}
      />
    </DataList>
  );
}
