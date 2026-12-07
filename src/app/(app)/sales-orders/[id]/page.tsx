import type { Metadata } from "next";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { DocumentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { canViewSalesPrice } from "@/features/items/access";
import { ProductionLinks } from "@/features/production/production-links";
import { exceedsCredit, getCreditStatus } from "@/features/sales-orders/credit";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { SalesOrderActions } from "@/features/sales-orders/sales-order-actions";
import { SalesOrderStatusBadge } from "@/features/sales-orders/sales-order-status";
import { ShipmentStatusBadge } from "@/features/shipments/shipment-status";
import { businessToday, formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { summarizeTax, taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "受注の詳細" };

export default async function SalesOrderDetailPage({ params }: PageProps<"/sales-orders/[id]">) {
  const user = await requirePermission("salesOrders.view");
  const order = await findByRouteId(params, getSalesOrder);
  const showPrice = canViewSalesPrice(user.permissions);
  const { status } = order;
  const today = businessToday();
  const isUnconfirmed = status === "DRAFT" || status === "PENDING";
  const credit = showPrice && isUnconfirmed ? await getCreditStatus(db, order.customerId) : null;

  return (
    <>
      <PageHeader
        title={order.number}
        description={order.subject}
        badge={<SalesOrderStatusBadge status={status} />}
        trail={[{ label: "販売管理" }, { label: "受注", href: "/sales-orders" }]}
        actions={<SalesOrderActions order={order} user={user} />}
      />
      {status === "DRAFT" && order.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {order.rejectionReason}</Notice>
      )}
      {status === "CANCELLED" && <Notice>取り消しました。理由: {order.cancelReason}</Notice>}
      {status === "COMPLETED" && order.closeReason && (
        <Notice>残りの出荷を打ち切って完了にしました。理由: {order.closeReason}</Notice>
      )}
      {credit?.limit && exceedsCredit(credit, order.totalAmount) && (
        <Notice tone="warning">
          確定すると与信限度額を超えます(限度額 {formatYen(credit.limit)} / 使用中 {formatYen(credit.used)} / この受注{" "}
          {formatYen(order.totalAmount)})。確定には承認者の確認が必要です。
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="受注の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${order.customerId}`}
                allowed={user.permissions.has("customers.view")}
              >
                {order.customer.name}
              </RelatedLink>,
            ],
            ["受注日", formatDate(order.orderDate)],
            ["得意先注文番号", order.customerOrderNumber],
            ["納入先", order.deliveryPlace],
            ["営業担当", order.salesRep?.name],
            ["備考", order.notes],
          ]}
        />
        <DetailCard
          title="処理の状況"
          items={[
            [
              "見積",
              order.quotation && (
                <RelatedLink
                  href={`/quotations/${order.quotation.id}`}
                  allowed={user.permissions.has("quotations.view")}
                >
                  {order.quotation.number} {order.quotation.subject}
                </RelatedLink>
              ),
            ],
            ["社内メモ", order.internalNotes],
            ["作成者", order.createdBy?.name],
            ["確定日時", order.confirmedAt && formatDateTime(order.confirmedAt)],
            ["与信承認の申請者", order.requestedBy?.name],
            [
              "与信承認",
              order.approvedAt &&
                `${order.approvedBy?.name ?? "システム"}(${formatDateTime(order.approvedAt)})`,
            ],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title={`明細(${order.lines.length}行)`}
        rows={order.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "right", value: (line) => line.lineNumber },
          {
            label: "製品",
            value: (line) => (
              <>
                <RelatedLink href={`/products/${line.itemId}`} allowed={user.permissions.has("products.view")}>
                  {line.name}
                </RelatedLink>
                {line.notes && <p className="text-xs text-muted-foreground">{line.notes}</p>}
              </>
            ),
          },
          { label: "図番・仕様", value: (line) => line.specification || "–" },
          {
            label: "納期",
            value: (line) => (
              <span className="inline-flex items-center gap-2">
                {formatDate(line.dueDate)}
                {status === "CONFIRMED" &&
                  line.shippedQuantity.lt(line.quantity) &&
                  isOverdue(line.dueDate, today) && <StatusBadge tone="danger">納期遅れ</StatusBadge>}
              </span>
            ),
          },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          {
            label: "出荷済",
            align: "right",
            value: (line) => <Quantity value={line.shippedQuantity} unit={line.unit} />,
          },
          {
            label: "手配",
            value: (line) =>
              line.fromStock ? (
                "在庫から出荷"
              ) : line.productionOrders.length > 0 ? (
                <ProductionLinks
                  orders={line.productionOrders}
                  allowed={user.permissions.has("productionOrders.view")}
                />
              ) : status === "CONFIRMED" && user.permissions.has("productionPlans.edit") ? (
                <RelatedLink href={`/production-plans/new?line=${line.id}`} allowed>
                  生産を計画
                </RelatedLink>
              ) : (
                "–"
              ),
          },
          showPrice && { label: "単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          showPrice && { label: "消費税", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          showPrice && { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        footer={
          showPrice && <DocumentTotals tax={summarizeTax(order.lines, order.taxRounding)} colSpan={10} />
        }
      />
      {user.permissions.has("shipments.view") && order.shipments.length > 0 && (
        <TableCard
          className="mt-5"
          title={`出荷(${order.shipments.length}件)`}
          rows={order.shipments}
          rowKey={(row) => row.id}
          empty="出荷はありません。"
          columns={[
            { label: "出荷番号", value: (row) => <PrimaryLink href={`/shipments/${row.id}`}>{row.number}</PrimaryLink> },
            { label: "出荷日", value: (row) => formatDate(row.shippedOn) },
            {
              label: "出荷した製品",
              value: (row) =>
                row.lines
                  .map(({ quantity, salesOrderLine: line }) => `${line.name} ${formatDecimal(quantity)}${line.unit}`)
                  .join("、"),
            },
            { label: "運送会社", value: (row) => [row.carrier, row.trackingNumber].filter(Boolean).join(" ") || "–" },
            { label: "状態", value: (row) => <ShipmentStatusBadge shipment={row} /> },
          ]}
        />
      )}
    </>
  );
}
