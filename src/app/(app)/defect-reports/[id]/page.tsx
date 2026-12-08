import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { isOverdue } from "@/features/defect-reports/columns";
import { ActionStatusBadge, DefectReportStatusBadge } from "@/features/defect-reports/defect-status";
import { getDefectReport, listAssignees } from "@/features/defect-reports/queries";
import {
  AddActionButton,
  CorrectiveActionButtons,
  DefectReportActions,
  InvestigationButton,
  missingForClose,
} from "@/features/defect-reports/report-actions";
import { ACTION_TYPE_LABELS, DEFECT_SOURCE_LABELS, DISPOSITION_LABELS } from "@/features/defect-reports/schema";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不適合の詳細" };

export default async function DefectReportPage({ params }: PageProps<"/defect-reports/[id]">) {
  const user = await requirePermission("inspections.view");
  const report = await findByRouteId(params, getDefectReport);
  const { item, inspection, workLog, productionOrder, customer, supplier, actions } = report;
  const { permissions } = user;
  const isActive = report.status === "OPEN" || report.status === "IN_PROGRESS";
  const missing = missingForClose(report);
  const assignees = isActive && permissions.has("inspections.edit") ? await listAssignees() : [];
  const isMaterial = item.type === "MATERIAL";
  const dayOf = (value: Date) => businessToday(value).replaceAll("-", "/");

  return (
    <>
      <PageHeader
        title={report.number}
        description={`${item.code} ${item.name} ${report.defectCategory.name}`}
        badge={<DefectReportStatusBadge status={report.status} />}
        trail={[{ label: "品質管理" }, { label: "不適合と対策", href: "/defect-reports" }]}
        actions={<DefectReportActions report={report} user={user} />}
      />
      {report.status === "CANCELLED" && <Notice>取り消しました。理由: {report.cancelReason}</Notice>}
      {isActive && (
        <Notice>
          {missing.length > 0
            ? `完了にするには、次が必要です: ${missing.join("、")}`
            : "すべての対策の効果を確認しました。承認する権限のある人が、完了にできます。"}
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="不適合の内容"
          items={[
            [
              "品目",
              <RelatedLink
                key="item"
                href={`/${isMaterial ? "materials" : "products"}/${item.id}`}
                allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
              >
                {item.code} {item.name}
              </RelatedLink>,
            ],
            ["発生日", formatDate(report.occurredOn)],
            ["見つけた場面", DEFECT_SOURCE_LABELS[report.source]],
            ...(inspection
              ? ([
                  [
                    "検査",
                    <RelatedLink key="inspection" href={`/inspections/${inspection.id}`} allowed>
                      {inspection.number}
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
            ...(workLog
              ? ([
                  [
                    "作業実績",
                    <RelatedLink key="work" href={`/work-logs/${workLog.id}`} allowed={permissions.has("workLogs.view")}>
                      {formatDate(workLog.workDate)} {workLog.operation.process.name}
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
            ...(productionOrder
              ? ([
                  [
                    "製造番号",
                    <RelatedLink
                      key="order"
                      href={`/production-orders/${productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      {productionOrder.number}
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
            ...(customer ? ([["得意先", customer.name]] as const) : []),
            ...(supplier ? ([["仕入先", supplier.name]] as const) : []),
            ["不良の分類", report.defectCategory.name],
            ["数量", `${formatDecimal(report.quantity)}${item.unit}`],
            ["内容", report.description],
            ["報告した人", report.reporter.name],
          ]}
        />
        <div className="grid gap-5">
          <DetailCard
            title="原因と扱い"
            aside={<InvestigationButton report={report} user={user} />}
            items={[
              ["原因", report.cause || "調査中"],
              ["不適合品の扱い", report.disposition ? DISPOSITION_LABELS[report.disposition] : "検討中"],
              ["扱いの補足", report.dispositionNotes],
            ]}
          />
          {report.closedAt && (
            <DetailCard
              title="完了"
              items={[
                ["完了日", dayOf(report.closedAt)],
                ["完了にした人", report.closedBy?.name ?? "システム"],
                ["所見", report.closeNotes],
              ]}
            />
          )}
        </div>
      </div>
      <TableCard
        className="mt-5"
        title="対策"
        aside={<AddActionButton report={report} user={user} assignees={assignees} />}
        rows={actions}
        rowKey={(row) => row.id}
        empty="対策はまだ登録していません。"
        columns={[
          { label: "種類", value: (row) => ACTION_TYPE_LABELS[row.type] },
          { label: "対策の内容", className: "min-w-44 whitespace-normal", value: (row) => row.description },
          {
            label: "期限・担当",
            value: (row) => (
              <>
                <span className={isOverdue(row) ? "font-bold text-destructive" : undefined}>{formatDate(row.dueDate)}</span>
                <span className="block text-xs text-muted-foreground">{row.assignee.name}</span>
              </>
            ),
          },
          {
            label: "実施した内容",
            className: "min-w-44 whitespace-normal",
            value: (row) =>
              row.completedOn ? (
                <>
                  {row.result}
                  <span className="block text-xs text-muted-foreground">
                    {formatDate(row.completedOn)} {row.completedBy?.name}
                  </span>
                </>
              ) : (
                "–"
              ),
          },
          {
            label: "効果の確認",
            className: "min-w-40 whitespace-normal",
            value: (row) =>
              row.verifiedAt ? (
                <>
                  {row.verification}
                  <span className="block text-xs text-muted-foreground">
                    {dayOf(row.verifiedAt)} {row.verifiedBy?.name}
                  </span>
                </>
              ) : (
                "–"
              ),
          },
          {
            label: "状態",
            value: (row) => <ActionStatusBadge status={row.status} overdue={isActive && isOverdue(row)} />,
          },
          isActive && {
            label: "操作",
            align: "right",
            value: (row) => <CorrectiveActionButtons report={report} action={row} user={user} />,
          },
        ]}
      />
      <DocumentHistory targets={[{ entityType: "defectReport", ids: [report.id] }]} showChanges />
    </>
  );
}
