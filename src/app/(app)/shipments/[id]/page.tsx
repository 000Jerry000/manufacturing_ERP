import { Ban } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { PdfLink } from "@/components/common/pdf-link";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { canViewSalesPrice } from "@/features/items/access";
import { AcceptShipmentButton } from "@/features/sales/sale-actions";
import { saleTypeLabel } from "@/features/sales/columns";
import { cancelShipmentAction } from "@/features/shipments/actions";
import { getShipment } from "@/features/shipments/queries";
import { shipmentStatusOf } from "@/features/shipments/schema";
import { ShipmentStatusBadge } from "@/features/shipments/shipment-status";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { salesAmount } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "出荷の詳細" };

export default async function ShipmentDetailPage({ params }: PageProps<"/shipments/[id]">) {
  const { permissions } = await requirePermission("shipments.view");
  const shipment = await findByRouteId(params, getShipment);
  const showPrice = canViewSalesPrice(permissions);
  const status = shipmentStatusOf(shipment);

  return (
    <>
      <PageHeader
        title={shipment.number}
        description={shipment.customer.name}
        badge={<ShipmentStatusBadge shipment={shipment} />}
        trail={[{ label: "販売管理" }, { label: "出荷", href: "/shipments" }]}
        actions={
          <>
            <PdfLink href={`/shipments/${shipment.id}/pdf`}>納品書</PdfLink>
            {showPrice && <PdfLink href={`/shipments/${shipment.id}/pdf?amount=1`}>納品書(金額入り)</PdfLink>}
            {!shipment.cancelledAt && !shipment.acceptedOn && permissions.has("shipments.edit") && (
              <ActionButton
                action={cancelShipmentAction}
                input={{ id: shipment.id, version: shipment.version }}
                success="出荷を取り消しました"
                dialog={{
                  title: "出荷を取り消す",
                  description:
                    "出荷した数を在庫と受注残に戻し、計上した売上を打ち消します。請求したあとは取り消せません。",
                  confirmLabel: "取り消す",
                  destructive: true,
                  fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
                }}
              >
                <Ban />
                出荷取消
              </ActionButton>
            )}
            {status === "WAITING" && permissions.has("sales.edit") && <AcceptShipmentButton shipment={shipment} />}
          </>
        }
      />
      {shipment.cancelledAt && (
        <Notice>
          {formatDateTime(shipment.cancelledAt)}に{shipment.cancelledBy?.name ?? "システム"}が取り消しました。理由:{" "}
          {shipment.cancelReason}
        </Notice>
      )}
      {status === "WAITING" && (
        <Notice>検収基準の得意先です。検収の連絡を受けて検収日を登録すると、売上に計上されます。</Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="出荷の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${shipment.customerId}`}
                allowed={permissions.has("customers.view")}
              >
                {shipment.customer.name}
              </RelatedLink>,
            ],
            [
              "受注",
              <RelatedLink
                key="order"
                href={`/sales-orders/${shipment.salesOrder.id}`}
                allowed={permissions.has("salesOrders.view")}
              >
                {shipment.salesOrder.number} {shipment.salesOrder.subject}
              </RelatedLink>,
            ],
            ["得意先注文番号", shipment.salesOrder.customerOrderNumber],
            ["出荷日", formatDate(shipment.shippedOn)],
            ["納入先", shipment.deliveryPlace],
            ["備考", shipment.notes],
          ]}
        />
        <DetailCard
          title="配送と売上"
          items={[
            ["出荷元の倉庫", shipment.warehouse.name],
            ["運送会社", shipment.carrier],
            ["送り状番号", shipment.trackingNumber],
            ["登録者", `${shipment.createdBy?.name ?? "システム"}(${formatDateTime(shipment.createdAt)})`],
            ...(shipment.recognition === "ACCEPTANCE"
              ? ([["検収日", shipment.acceptedOn && formatDate(shipment.acceptedOn)]] as const)
              : []),
            [
              "売上",
              shipment.sales.length > 0 && (
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {shipment.sales.map((sale) => (
                    <RelatedLink key={sale.id} href={`/sales/${sale.id}`} allowed={permissions.has("sales.view")}>
                      {sale.number}({saleTypeLabel(sale)})
                    </RelatedLink>
                  ))}
                </span>
              ),
            ],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title={`明細(${shipment.lines.length}行)`}
        rows={shipment.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "right", value: (line) => line.lineNumber },
          {
            label: "製品",
            value: ({ salesOrderLine: ordered }) => (
              <RelatedLink href={`/products/${ordered.itemId}`} allowed={permissions.has("products.view")}>
                <span className="mr-2 tabular-nums">{ordered.item.code}</span>
                {ordered.name}
              </RelatedLink>
            ),
          },
          { label: "図番・仕様", value: (line) => line.salesOrderLine.specification || "–" },
          {
            label: "ロット",
            value: ({ stockMovements, salesOrderLine: { unit } }) =>
              stockMovements.map(
                ({ lot, quantity }) =>
                  lot && (
                    <p key={lot.id}>
                      <RelatedLink href={`/inventory/lots/${lot.id}`} allowed={permissions.has("inventory.view")}>
                        {lot.number}
                      </RelatedLink>
                      {stockMovements.length > 1 && (
                        <span className="ml-2 text-xs">
                          <Quantity value={quantity.neg()} unit={unit} />
                        </span>
                      )}
                    </p>
                  ),
              ),
          },
          {
            label: "受注数",
            align: "right",
            value: (line) => <Quantity value={line.salesOrderLine.quantity} unit={line.salesOrderLine.unit} />,
          },
          {
            label: "出荷数",
            align: "right",
            value: (line) => <Quantity value={line.quantity} unit={line.salesOrderLine.unit} className="font-bold" />,
          },
          showPrice && {
            label: "単価",
            align: "right",
            value: (line) => <UnitPrice line={line.salesOrderLine} />,
          },
          showPrice && {
            label: "金額(税抜)",
            align: "right",
            value: (line) => formatYen(salesAmount(line.quantity, line.salesOrderLine)),
          },
        ]}
      />
    </>
  );
}
