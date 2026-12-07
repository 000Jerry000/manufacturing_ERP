import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { listProductionOrders } from "@/features/production/queries";
import { PRODUCTION_STATUS, productionListSchema } from "@/features/production/schema";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製造指示" };

export default async function ProductionOrdersPage({ searchParams }: PageProps<"/production-orders">) {
  const { permissions } = await requirePermission("productionOrders.view");
  const params = productionListSchema.parse(await searchParams);
  const { total, rows } = await listProductionOrders(params);
  const today = businessToday();

  return (
    <DataList
      title="製造指示"
      description="生産計画から発行した製造指示の、進み具合と予定を確認します。"
      trail={[{ label: "生産管理" }]}
      path="/production-orders"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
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
        {
          label: "製品",
          value: (row) => (
            <>
              <span className="mr-2 tabular-nums">{row.item.code}</span>
              {row.item.name}
            </>
          ),
        },
        { label: "数量", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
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
              {!["COMPLETED", "CANCELLED"].includes(row.status) &&
                (toIsoDate(row.dueDate) < today ? (
                  <StatusBadge tone="danger">遅れ</StatusBadge>
                ) : (
                  row.plannedEnd > row.dueDate && <StatusBadge tone="warning">遅れ見込み</StatusBadge>
                ))}
            </span>
          ),
        },
        {
          label: "工程",
          value: (row) => {
            const done = row.operations.filter((operation) => operation.status === "COMPLETED").length;
            const current = row.operations.find((operation) => operation.status !== "COMPLETED");
            return (
              <span className="tabular-nums">
                {done}/{row.operations.length}
                {current && row.status !== "PLANNED" && row.status !== "CANCELLED" && (
                  <span className="ml-2 text-muted-foreground">{current.process.name}</span>
                )}
              </span>
            );
          },
        },
        { label: "状態", value: (row) => <ProductionStatusBadge status={row.status} /> },
      ]}
    />
  );
}
