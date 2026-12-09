import { ClipboardCheck, PackageCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { DueDate } from "@/components/common/due-date";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { listCompletions } from "@/features/completions/queries";
import { COMPLETION_VIEWS, completionListSchema } from "@/features/completions/schema";
import { listDepartments } from "@/features/departments/service";
import { canApproveInspection } from "@/features/inspections/access";
import { InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { canViewProductCost } from "@/features/items/access";
import { PriorityBadge } from "@/features/production/production-status";
import { optionsOf } from "@/lib/fields";
import { formatDateTime, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "生産の完成" };

export default async function ProductionCompletionsPage({ searchParams }: PageProps<"/production-completions">) {
  const user = await requirePermission("productionOrders.view");
  const { permissions } = user;
  const params = completionListSchema.parse(await searchParams);
  const [{ total, rows }, departments] = await Promise.all([listCompletions(params), listDepartments()]);
  const isWaiting = params.view === "WAITING";

  return (
    <DataList
      title="生産の完成"
      description={
        isWaiting
          ? "全工程が終わった製造指示です。最終検査の合格を確かめて完成を登録すると、部材の消費と完成品の入庫を行います。"
          : "完成した製造指示の、完成数と実績です。"
      }
      path="/production-completions"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      empty={
        isWaiting
          ? "完成を待つ製造指示はありません。全工程が完了すると、ここに表示されます。"
          : "条件に一致する製造指示はありません。検索条件を変えてお試しください。"
      }
      filters={[
        { type: "select", name: "view", label: "表示", options: optionsOf(COMPLETION_VIEWS) },
        { type: "text", name: "q", label: "製造番号・製品・受注番号・得意先" },
        {
          type: "select",
          name: "department",
          label: "担当部署",
          options: [{ value: "ALL", label: "すべて" }, ...departments.map((row) => ({ value: row.id, label: row.name }))],
        },
        ...(isWaiting
          ? []
          : ([
              { type: "date", name: "from", label: "完成日(から)" },
              { type: "date", name: "to", label: "完成日(まで)" },
            ] as const)),
      ]}
      columns={[
        {
          label: "製造番号",
          sortKey: "number",
          value: (row) => (
            <span className="inline-flex items-center gap-2">
              <PrimaryLink href={`/production-orders/${row.id}`}>{row.number}</PrimaryLink>
              <PriorityBadge priority={row.priority} />
            </span>
          ),
        },
        {
          label: "製品",
          value: (row) => (
            <>
              <span className="mr-2 tabular-nums">{row.item.code}</span>
              {row.item.name}
            </>
          ),
        },
        {
          label: "受注",
          value: (row) =>
            row.salesOrderLine ? (
              <RelatedLink
                href={`/sales-orders/${row.salesOrderLine.salesOrder.id}`}
                allowed={permissions.has("salesOrders.view")}
              >
                {row.salesOrderLine.salesOrder.number}
              </RelatedLink>
            ) : (
              "在庫用"
            ),
        },
        { label: "製造数", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
        {
          label: isWaiting ? "完成の見込み" : "完成数",
          align: "right",
          value: (row) => (
            <>
              <Quantity value={row.producedQuantity} unit={row.item.unit} className="font-bold" />
              <span className="block text-xs text-muted-foreground">{row.yieldPercent}%</span>
            </>
          ),
        },
        {
          label: "必要日",
          sortKey: "dueDate",
          value: (row) => <DueDate date={row.dueDate} isLate={row.isLate} />,
        },
        isWaiting && {
          label: "全工程の完了",
          value: (row) => (row.finishedAt ? formatDateTime(row.finishedAt) : "–"),
        },
        isWaiting && {
          label: "最終検査",
          value: (row) =>
            row.inspection ? (
              <span className="inline-flex items-center gap-2">
                <RelatedLink href={`/inspections/${row.inspection.id}`} allowed={permissions.has("inspections.view")}>
                  {row.inspection.number}
                </RelatedLink>
                <InspectionStatusBadge status={row.inspection.status} />
              </span>
            ) : (
              <StatusBadge tone="neutral">未登録</StatusBadge>
            ),
        },
        !isWaiting && {
          label: "完成",
          sortKey: "completedAt",
          value: (row) => row.completedAt && formatDateTime(row.completedAt),
        },
        !isWaiting && {
          label: "ロット番号",
          value: (row) =>
            row.lot ? (
              <RelatedLink href={`/inventory/lots/${row.lot.id}`} allowed={permissions.has("inventory.view")}>
                {row.lot.number}
              </RelatedLink>
            ) : (
              "–"
            ),
        },
        !isWaiting && { label: "入庫先", value: (row) => row.inspection?.warehouse?.name ?? "–" },
        !isWaiting &&
          canViewProductCost(permissions) && {
            label: "実際原価",
            align: "right",
            value: (row) => (row.costs[0] ? formatYen(row.costs[0].totalCost) : "–"),
          },
        isWaiting &&
          (permissions.has("inspections.edit") || permissions.has("inspections.approve")) && {
            label: "操作",
            align: "action",
            value: (row) =>
              row.inspection ? (
                canApproveInspection(row.inspection, user) && (
                  <Button size="sm" asChild>
                    <Link href={`/production-orders/${row.id}/complete`}>
                      <PackageCheck />
                      完成を登録
                    </Link>
                  </Button>
                )
              ) : (
                permissions.has("inspections.edit") && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/inspections/new?order=${row.id}`}>
                      <ClipboardCheck />
                      最終検査
                    </Link>
                  </Button>
                )
              ),
          },
      ]}
    />
  );
}
