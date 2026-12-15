import type { Metadata } from "next";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { documentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { UnitPrice } from "@/components/common/unit-price";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { canViewSalesPrice } from "@/features/items/access";
import { ProductionLinks } from "@/features/production/production-links";
import { unplannedQuantity } from "@/features/production/queries";
import { arrangementOf } from "@/features/production/schema";
import { saleTypeLabel } from "@/features/sales/columns";
import { listSalesOfOrder } from "@/features/sales/queries";
import { exceedsCredit, getCreditStatus } from "@/features/sales-orders/credit";
import { orderFlow } from "@/features/sales-orders/flow";
import { OrderFlowCard } from "@/features/sales-orders/order-flow-card";
import { backlogAmountOf, outstandingOf, processingOf, producedOf } from "@/features/sales-orders/progress";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { SalesOrderActions } from "@/features/sales-orders/sales-order-actions";
import { SalesOrderStatusBadge } from "@/features/sales-orders/sales-order-status";
import { ShipmentStatusBadge } from "@/features/shipments/shipment-status";
import { businessToday, formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { discountTotal, summarizeTax, taxRateLabel } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "受注の詳細" };

export default async function SalesOrderDetailPage({ params }: PageProps<"/sales-orders/[id]">) {
  const user = await requirePermission("salesOrders.view");
  const order = await findByRouteId(params, getSalesOrder);
  const can = (permission: Permission) => user.permissions.has(permission);
  const showPrice = canViewSalesPrice(user.permissions);
  const { status, linksInventory } = order;
  const today = businessToday();
  const isUnconfirmed = status === "DRAFT" || status === "PENDING";
  // 売上は金額を含むため、売上と請求の両方を参照できる人にだけ示す
  const sales = !isUnconfirmed && can("sales.view") && can("invoices.view") ? await listSalesOfOrder(order.id) : null;
  const credit = showPrice && isUnconfirmed ? await getCreditStatus(db, order.customerId) : null;

  return (
    <>
      <PageHeader
        title={order.number}
        description={order.subject}
        badge={<SalesOrderStatusBadge order={order} />}
        trail={[{ label: "受注", href: "/sales-orders" }]}
        actions={<SalesOrderActions order={order} user={user} />}
      />
      {status === "DRAFT" && order.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {order.rejectionReason}</Notice>
      )}
      {status === "CANCELLED" && <Notice>取り消しました。理由: {order.cancelReason}</Notice>}
      {status === "COMPLETED" && order.closeReason && (
        <Notice>{linksInventory ? "残りの出荷" : "残り"}を打ち切って完了にしました。理由: {order.closeReason}</Notice>
      )}
      {status !== "CANCELLED" && (
        <OrderFlowCard
          steps={orderFlow(order, sales && sales.filter((row) => !row.reversesId && !row.reversedBy))}
        />
      )}
      {credit?.limit && exceedsCredit(credit, order.totalAmount) && (
        <Notice tone="warning">
          確定すると与信限度額を超えます(限度額 {formatYen(credit.limit)} / 使用中 {formatYen(credit.used)} / この受注{" "}
          {formatYen(order.totalAmount)})。確定には承認者の確認が必要です。
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="受注の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${order.customerId}`}
                allowed={can("customers.view")}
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
                  allowed={can("quotations.view")}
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
        className="mt-4"
        title={`明細(${order.lines.length}行)`}
        rows={order.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "index", value: (line) => line.lineNumber },
          {
            label: "製品",
            value: (line) => (
              <>
                <RelatedLink href={`/products/${line.itemId}`} allowed={can("products.view")}>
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
          showPrice && { label: "単価", align: "right", value: (line) => <UnitPrice line={line} /> },
          showPrice && { label: "消費税", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          showPrice && { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        totals={
          showPrice && documentTotals(summarizeTax(order.lines, order.taxRounding), discountTotal(order.lines))
        }
      />
      {!isUnconfirmed && status !== "CANCELLED" && (
        <TableCard
          className="mt-4"
          title={linksInventory ? "生産と出荷の進み具合" : "製造と売上の進み具合"}
          aside={
            showPrice &&
            status === "CONFIRMED" && (
              <span className="text-sm text-muted-foreground">
                受注残高(税抜){" "}
                <strong className="text-base text-foreground tabular-nums">{formatYen(backlogAmountOf(order))}</strong>
              </span>
            )
          }
          rows={order.lines}
          rowKey={(line) => line.id}
          empty="明細はありません。"
          columns={[
            { label: "行", align: "index", value: (line) => line.lineNumber },
            { label: "製品", value: (line) => line.name },
            {
              label: "手配",
              value: (line) => {
                if (line.fromStock) return "在庫から出荷";
                const arrangement = arrangementOf(line.id, !linksInventory || !!line.quotationLine?.processes.length);
                return (
                  <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                    {line.productionOrders.length > 0 && (
                      <ProductionLinks orders={line.productionOrders} allowed={can("productionOrders.view")} />
                    )}
                    {status === "CONFIRMED" && unplannedQuantity(line).gt(0) && can("productionPlans.edit") ? (
                      <RelatedLink href={arrangement.href} allowed>
                        {arrangement.label}
                      </RelatedLink>
                    ) : (
                      line.productionOrders.length === 0 && "未手配"
                    )}
                  </span>
                );
              },
            },
            {
              label: "終わった工程",
              align: "right",
              value: (line) => {
                const operations = line.productionOrders.flatMap((row) => row.operations);
                const completed = operations.filter((row) => row.status === "COMPLETED");
                return operations.length > 0 ? `${completed.length} / ${operations.length}` : "–";
              },
            },
            { label: "加工区分", value: (line) => processingOf(line) ?? "–" },
            { label: "受注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
            {
              label: "完成数",
              align: "right",
              value: (line) => (line.fromStock ? "–" : <Quantity value={producedOf(line)} unit={line.unit} />),
            },
            {
              label: linksInventory ? "出荷済" : "売上計上済",
              align: "right",
              value: (line) => <Quantity value={line.shippedQuantity} unit={line.unit} />,
            },
            {
              label: "受注残",
              align: "right",
              value: (line) => <Quantity value={outstandingOf(line, status)} unit={line.unit} className="font-bold" />,
            },
          ]}
        />
      )}
      {linksInventory && can("shipments.view") && order.shipments.length > 0 && (
        <TableCard
          className="mt-4"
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
      {sales && sales.length > 0 && (
        <TableCard
          className="mt-4"
          title={`売上と請求(${sales.length}件)`}
          rows={sales}
          rowKey={(row) => row.id}
          empty="売上はありません。"
          rowClassName={(row) => (row.reversesId || row.reversedBy ? "text-muted-foreground" : undefined)}
          columns={[
            { label: "売上番号", value: (row) => <PrimaryLink href={`/sales/${row.id}`}>{row.number}</PrimaryLink> },
            { label: "種類", value: (row) => saleTypeLabel(row) },
            { label: "計上日", value: (row) => formatDate(row.salesDate) },
            linksInventory && { label: "出荷番号", value: (row) => row.shipment?.number ?? "–" },
            { label: "金額(税抜)", align: "right", value: (row) => formatYen(row.amount) },
            {
              label: "請求",
              value: (row) => {
                if (row.reversesId || row.reversedBy) return <StatusBadge tone="danger">取消</StatusBadge>;
                const invoice = row.invoices[0]?.invoice;
                if (!invoice) return <StatusBadge tone="warning">未請求</StatusBadge>;
                return (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <RelatedLink href={`/invoices/${invoice.id}`} allowed>
                      {invoice.number}
                    </RelatedLink>
                    <InvoiceStatusBadge invoice={invoice} />
                  </span>
                );
              },
            },
            can("payments.view") && {
              label: "入金番号",
              value: (row) => {
                const payments = new Map(
                  row.invoices.flatMap(({ invoice }) => invoice.allocations.map(({ payment }) => [payment.id, payment.number])),
                );
                if (payments.size === 0) return "–";
                return (
                  <span className="inline-flex flex-wrap gap-2">
                    {[...payments].map(([id, number]) => (
                      <RelatedLink key={id} href={`/payments/${id}`} allowed>
                        {number}
                      </RelatedLink>
                    ))}
                  </span>
                );
              },
            },
          ]}
        />
      )}
      <DocumentHistory
        targets={[
          { entityType: "salesOrder", ids: [order.id] },
          ...(can("shipments.view")
            ? [{ entityType: "shipment" as const, ids: order.shipments.map((row) => row.id) }]
            : []),
        ]}
      />
    </>
  );
}
