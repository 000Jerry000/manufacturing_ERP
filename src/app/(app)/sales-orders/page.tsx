import type { Metadata } from "next";
import { bulkApproval } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { canViewSalesPrice } from "@/features/items/access";
import { approveSalesOrdersAction } from "@/features/sales-orders/actions";
import { backlogAmountOf, producedPercent, shipmentProgress } from "@/features/sales-orders/progress";
import { listSalesOrders } from "@/features/sales-orders/queries";
import { SalesOrderStatusBadge } from "@/features/sales-orders/sales-order-status";
import { SALES_ORDER_STATUS, WAITING_ORDER_LABELS, salesOrderListSchema } from "@/features/sales-orders/schema";
import { loadFlowSetting } from "@/features/settings/service";
import { statusFilterOptions } from "@/lib/fields";
import { businessToday, formatDate, formatYen } from "@/lib/format";
import { isOverdue, nextDueDateOf, progressPercent } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "受注" };

export default async function SalesOrdersPage({ searchParams }: PageProps<"/sales-orders">) {
  const user = await requirePermission("salesOrders.view");
  const { permissions } = user;
  const showPrice = canViewSalesPrice(permissions);
  const params = salesOrderListSchema.parse(await searchParams);
  const [{ total, rows }, { linksInventory }] = await Promise.all([listSalesOrders(params), loadFlowSetting(db)]);
  const today = businessToday();

  return (
    <DataList
      title="受注"
      description="得意先からの注文を登録し、納期、生産と出荷の進み具合、受注残を確認します。"
      path="/sales-orders"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.customer.name}`}
      bulkActions={[
        bulkApproval(user, "salesOrders.approve", {
          action: approveSalesOrdersAction,
          description: "受注を確定し、生産と出荷の手配を始められるようにします。申請した人に通知します。",
        }),
      ]}
      create={permissions.has("salesOrders.edit") && { href: "/sales-orders/new", label: "受注を登録" }}
      empty="条件に一致する受注はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "受注番号・注文番号・件名・得意先" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: statusFilterOptions(SALES_ORDER_STATUS, {
            LATE: { label: "納期遅れ" },
            ...(!linksInventory && { ...WAITING_ORDER_LABELS, COMPLETED: { label: "出荷完了・売上計上済" } }),
          }),
        },
        { type: "date", name: "dueFrom", label: "納期(から)" },
        { type: "date", name: "dueTo", label: "納期(まで)" },
      ]}
      columns={[
        {
          label: "受注番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/sales-orders/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <SalesOrderStatusBadge order={row} /> },
        { label: "受注日", sortKey: "orderDate", value: (row) => formatDate(row.orderDate) },
        { label: "得意先", value: (row) => row.customer.name, className: "max-w-40 truncate" },
        { label: "件名", value: (row) => row.subject, className: "max-w-40 truncate" },
        showPrice && {
          label: "金額(税抜)",
          sortKey: "subtotal",
          align: "right",
          value: (row) => formatYen(row.subtotal),
        },
        showPrice && {
          label: "受注残(税抜)",
          align: "right",
          value: (row) => (row.status === "CONFIRMED" ? formatYen(backlogAmountOf(row)) : "–"),
        },
        {
          label: "次の納期",
          value: (row) => {
            const dueDate = row.status === "CANCELLED" ? null : nextDueDateOf(shipmentProgress(row.lines));
            if (!dueDate) return "–";
            return (
              <span className="inline-flex items-center gap-2">
                {formatDate(dueDate)}
                {row.status === "CONFIRMED" && isOverdue(dueDate, today) && (
                  <StatusBadge tone="danger">納期遅れ</StatusBadge>
                )}
              </span>
            );
          },
        },
        {
          label: "完成",
          align: "right",
          value: (row) => {
            const percent = producedPercent(row.lines);
            return percent === null ? "在庫" : `${percent}%`;
          },
        },
        { label: "出荷", align: "right", value: (row) => `${progressPercent(shipmentProgress(row.lines))}%` },
        { label: "営業担当", value: (row) => row.salesRep?.name ?? "–" },
      ]}
    />
  );
}
