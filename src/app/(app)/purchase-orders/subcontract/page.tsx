import { FilePlus2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { canViewMaterialCost } from "@/features/items/access";
import { orderOperationAction } from "@/features/purchase-orders/actions";
import { PurchaseNav } from "@/features/purchase-orders/purchase-nav";
import { listOperationsToOrder } from "@/features/purchase-orders/queries";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "外注の手配" };

export default async function SubcontractPage() {
  const { permissions } = await requirePermission("purchaseOrders.view");
  const rows = await listOperationsToOrder();
  const today = businessToday();

  return (
    <>
      <PageHeader
        title="外注の手配"
        description="製造指示を発行した製品の外注工程のうち、まだ発注していないものです。"
      trail={[{ label: "発注", href: "/purchase-orders" }]}
        />
      <PurchaseNav current="/purchase-orders/subcontract" />
      <TableCard
        title={`発注が必要な外注工程(${rows.length}件)`}
        rows={rows}
        rowKey={(row) => row.id}
        empty="発注が必要な外注工程はありません。"
        columns={[
          {
            label: "加工の予定",
            value: (row) => (
              <span className="inline-flex items-center gap-2">
                {formatDate(row.plannedStart)} 〜 {formatDate(row.plannedEnd)}
                {isOverdue(row.plannedStart, today) && <StatusBadge tone="danger">手配遅れ</StatusBadge>}
              </span>
            ),
          },
          {
            label: "製造指示",
            value: (row) => (
              <RelatedLink
                href={`/production-orders/${row.productionOrder.id}`}
                allowed={permissions.has("productionOrders.view")}
              >
                {row.productionOrder.number}
              </RelatedLink>
            ),
          },
          { label: "製品", value: (row) => `${row.productionOrder.item.code} ${row.productionOrder.item.name}` },
          { label: "工程", value: (row) => row.process.name },
          { label: "外注先", value: (row) => row.supplier?.name ?? "未定" },
          {
            label: "数量",
            align: "right",
            value: (row) => <Quantity value={row.productionOrder.quantity} unit={row.productionOrder.item.unit} />,
          },
          canViewMaterialCost(permissions) && {
            label: "外注単価",
            align: "right",
            value: (row) => formatDecimal(row.outsourceUnitPrice),
          },
          permissions.has("purchaseOrders.edit") && {
            label: "手配",
            align: "right",
            value: (row) => (
              <ActionButton
                action={orderOperationAction}
                input={{ operationId: row.id }}
                size="sm"
                variant="default"
                success="外注加工の発注を作成しました"
              >
                <FilePlus2 />
                発注を作成
              </ActionButton>
            ),
          },
        ]}
      />
    </>
  );
}
