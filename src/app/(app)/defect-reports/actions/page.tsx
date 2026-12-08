import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { isOverdue } from "@/features/defect-reports/columns";
import { DefectNav } from "@/features/defect-reports/defect-nav";
import { ActionStatusBadge } from "@/features/defect-reports/defect-status";
import { listActions } from "@/features/defect-reports/queries";
import { ACTION_STATE_LABELS, ACTION_TYPE_LABELS, actionListSchema } from "@/features/defect-reports/schema";
import { filterOptionsOf } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "対策の一覧" };

export default async function CorrectiveActionsPage({ searchParams }: PageProps<"/defect-reports/actions">) {
  await requirePermission("inspections.view");
  const params = actionListSchema.parse(await searchParams);
  const { total, rows } = await listActions(params);

  return (
    <DataList
      title="対策の一覧"
      description="不適合への応急処置、是正処置、予防処置です。実施と効果の確認は、不適合の詳細で記録します。"
      trail={[{ label: "不適合と対策", href: "/defect-reports" }]}
      path="/defect-reports/actions"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.defectReport.number} ${row.description}`}
      empty="条件に一致する対策はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "番号・品目・担当・内容" },
        { type: "select", name: "state", label: "状態", options: filterOptionsOf(ACTION_STATE_LABELS) },
        { type: "select", name: "type", label: "対策の種類", options: filterOptionsOf(ACTION_TYPE_LABELS) },
      ]}
      columns={[
        {
          label: "期限",
          sortKey: "dueDate",
          value: (row) => (
            <span className={isOverdue(row) ? "font-bold text-destructive" : undefined}>{formatDate(row.dueDate)}</span>
          ),
        },
        {
          label: "不適合番号",
          sortKey: "number",
          value: ({ defectReport }) => (
            <PrimaryLink href={`/defect-reports/${defectReport.id}`}>{defectReport.number}</PrimaryLink>
          ),
        },
        { label: "状態", value: (row) => <ActionStatusBadge status={row.status} overdue={isOverdue(row)} /> },
        {
          label: "品目",
          className: "max-w-56 truncate",
          value: ({ defectReport: { item } }) => `${item.code} ${item.name}`,
        },
        { label: "種類", value: (row) => ACTION_TYPE_LABELS[row.type] },
        { label: "対策の内容", className: "max-w-96 whitespace-normal", value: (row) => row.description },
        {
          label: "担当する人",
          value: ({ assignee }) => (
            <>
              {assignee.name}
              <span className="block text-xs text-muted-foreground">{assignee.department.name}</span>
            </>
          ),
        },
        {
          label: "実施日",
          sortKey: "completedOn",
          value: (row) => (row.completedOn ? formatDate(row.completedOn) : "–"),
        },
        { label: "確認した人", value: (row) => row.verifiedBy?.name ?? "–" },
      ]}
    >
      <DefectNav current="/defect-reports/actions" />
    </DataList>
  );
}
