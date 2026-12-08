import { Send } from "lucide-react";
import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { ProgressBar } from "@/components/common/progress-bar";
import { loadCalendar } from "@/features/calendar/service";
import { listDepartments } from "@/features/departments/service";
import { releaseProductionOrdersAction } from "@/features/production/actions";
import { assessDelay, toSteps } from "@/features/production/delay";
import { DelayBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { listProductionOrders } from "@/features/production/queries";
import { actualPercent } from "@/features/production/schedule";
import { PRIORITY_LABELS, PRODUCTION_STATUS, productionListSchema } from "@/features/production/schema";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "製造指示" };

export default async function ProductionOrdersPage({ searchParams }: PageProps<"/production-orders">) {
  const { permissions } = await requirePermission("productionOrders.view");
  const params = productionListSchema.parse(await searchParams);
  const [{ total, rows }, departments, calendar] = await Promise.all([
    listProductionOrders(params),
    listDepartments(),
    loadCalendar(db),
  ]);
  const today = businessToday();

  return (
    <DataList
      title="製造指示"
      description="生産計画から発行した製造指示の、進み具合と予定を確認します。"
      path="/production-orders"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.item.name}`}
      bulkActions={[
        permissions.has("productionOrders.approve") && {
          label: "発行",
          icon: <Send />,
          action: releaseProductionOrdersAction,
          description: "製造指示を発行し、材料の出庫と作業を始められるようにします。担当者に通知します。",
          target: ({ id, version, status }) => (status === "PLANNED" ? { id, version } : null),
        },
      ]}
      empty="条件に一致する製造指示はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製造番号・製品・受注番号・得意先" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "OPEN", label: "完成前すべて" },
            { value: "LATE", label: "必要日を過ぎたもの" },
            { value: "ALL", label: "すべて" },
            ...Object.entries(PRODUCTION_STATUS).map(([value, { label }]) => ({ value, label })),
          ],
        },
        {
          type: "select",
          name: "department",
          label: "担当部署",
          options: [{ value: "ALL", label: "すべて" }, ...departments.map((row) => ({ value: row.id, label: row.name }))],
        },
        {
          type: "select",
          name: "priority",
          label: "優先度",
          options: [{ value: "ALL", label: "すべて" }, ...optionsOf(PRIORITY_LABELS)],
        },
        { type: "date", name: "dueFrom", label: "必要日(から)" },
        { type: "date", name: "dueTo", label: "必要日(まで)" },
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
        { label: "状態", value: (row) => <ProductionStatusBadge status={row.status} /> },
        {
          label: "製品・受注",
          value: (row) => (
            <>
              <span className="mr-2 tabular-nums">{row.item.code}</span>
              {row.item.name}
              <span className="block text-xs text-muted-foreground">
                {row.salesOrderLine ? (
                  <RelatedLink
                    href={`/sales-orders/${row.salesOrderLine.salesOrder.id}`}
                    allowed={permissions.has("salesOrders.view")}
                  >
                    {row.salesOrderLine.salesOrder.number}
                  </RelatedLink>
                ) : (
                  "在庫用"
                )}
              </span>
            </>
          ),
        },
        { label: "数量", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
        {
          label: "予定",
          sortKey: "plannedStart",
          value: (row) => `${formatDate(row.plannedStart).slice(5)}〜${formatDate(row.plannedEnd).slice(5)}`,
        },
        {
          label: "必要日",
          sortKey: "dueDate",
          value: (row) => (
            <span className="inline-flex items-center gap-2">
              {formatDate(row.dueDate)}
              {!["COMPLETED", "CANCELLED"].includes(row.status) && (
                <DelayBadge delay={assessDelay(row, today, calendar)} />
              )}
            </span>
          ),
        },
        {
          label: "担当",
          value: (row) =>
            row.department || row.manager ? (
              <>
                {row.department?.name}
                {row.manager && <span className="block text-xs text-muted-foreground">{row.manager.name}</span>}
              </>
            ) : (
              "–"
            ),
        },
        {
          label: "進み具合",
          value: (row) => {
            const percent = actualPercent(toSteps(row.operations), row.quantity);
            const current = row.operations.find((operation) => operation.status !== "COMPLETED");
            return (
              <>
                <ProgressBar value={percent} max={100} label={`${row.number}の進み具合`} text={`${percent}%`} />
                {current && ["RELEASED", "IN_PROGRESS"].includes(row.status) && (
                  <span className="block text-xs text-muted-foreground">{current.process.name}</span>
                )}
              </>
            );
          },
        },
      ]}
    />
  );
}
