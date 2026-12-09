import { PackageSearch } from "lucide-react";
import { bulkApproval } from "@/components/common/bulk-actions";
import type { Metadata } from "next";
import Link from "next/link";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { approvePurchaseOrdersAction } from "@/features/purchase-orders/actions";
import { PurchaseNav } from "@/features/purchase-orders/purchase-nav";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { listPurchaseOrders, receiptProgress } from "@/features/purchase-orders/queries";
import {
  PARTIALLY_RECEIVED,
  PURCHASE_ORDER_STATUS,
  PURCHASE_ORDER_TYPE_LABELS,
  purchaseOrderListSchema,
} from "@/features/purchase-orders/schema";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { filterOptionsOf, recordFilterOptions, statusFilterOptions } from "@/lib/fields";
import { businessToday, formatDate, formatYen } from "@/lib/format";
import { isOverdue, nextDueDateOf, progressPercent } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "発注" };

export default async function PurchaseOrdersPage({ searchParams }: PageProps<"/purchase-orders">) {
  const user = await requirePermission("purchaseOrders.view");
  const { permissions } = user;
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(purchaseOrderListSchema.parse(await searchParams), showPrice, "number");
  const [{ total, rows }, suppliers] = await Promise.all([listPurchaseOrders(params), listSupplierOptions()]);
  const today = businessToday();
  const canEdit = permissions.has("purchaseOrders.edit");

  return (
    <DataList
      title="発注"
      description="仕入先への発注を登録し、承認と入荷の進み具合を確認します。"
      path="/purchase-orders"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.supplier.name}`}
      bulkActions={[
        bulkApproval(user, "purchaseOrders.approve", {
          action: approvePurchaseOrdersAction,
          description: "承認すると発注済になり、注文書を出力できるようになります。申請した人に通知します。",
        }),
      ]}
      create={canEdit && { href: "/purchase-orders/new", label: "発注を登録" }}
      actions={
        canEdit &&
        permissions.has("purchaseRequests.view") && (
          <Button variant="outline" asChild>
            <Link href="/purchase-requests/suggestions">
              <PackageSearch />
              手配の提案
            </Link>
          </Button>
        )
      }
      empty="条件に一致する発注はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "発注番号・仕入先・品名" },
        { type: "select", name: "supplier", label: "仕入先", options: recordFilterOptions(suppliers) },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: statusFilterOptions(PURCHASE_ORDER_STATUS, {
            LATE: { label: "納期遅れ" },
            PARTIAL: PARTIALLY_RECEIVED,
          }),
        },
        { type: "select", name: "type", label: "区分", options: filterOptionsOf(PURCHASE_ORDER_TYPE_LABELS) },
        { type: "date", name: "dueFrom", label: "納期(から)" },
        { type: "date", name: "dueTo", label: "納期(まで)" },
      ]}
      columns={[
        {
          label: "発注番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/purchase-orders/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <PurchaseOrderStatusBadge order={row} /> },
        { label: "発注日", sortKey: "orderDate", value: (row) => formatDate(row.orderDate) },
        { label: "区分", value: (row) => PURCHASE_ORDER_TYPE_LABELS[row.type] },
        { label: "仕入先", value: (row) => row.supplier.name },
        showPrice && {
          label: "金額(税抜)",
          sortKey: "subtotal",
          align: "right",
          value: (row) => formatYen(row.subtotal),
        },
        {
          label: "次の納期",
          value: (row) => {
            const isClosed = row.status === "CANCELLED" || row.status === "COMPLETED";
            const dueDate = isClosed ? null : nextDueDateOf(receiptProgress(row.lines));
            if (!dueDate) return "–";
            return (
              <span className="inline-flex items-center gap-2">
                {formatDate(dueDate)}
                {row.status === "ORDERED" && isOverdue(dueDate, today) && (
                  <StatusBadge tone="danger">納期遅れ</StatusBadge>
                )}
              </span>
            );
          },
        },
        { label: "入荷", align: "right", value: (row) => `${progressPercent(receiptProgress(row.lines))}%` },
        { label: "作成者", value: (row) => row.createdBy?.name ?? "–" },
      ]}
    >
      <PurchaseNav current="/purchase-orders" />
    </DataList>
  );
}
