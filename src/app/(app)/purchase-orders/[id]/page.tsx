import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { documentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewMaterialCost } from "@/features/items/access";
import { PurchaseOrderActions } from "@/features/purchase-orders/purchase-order-actions";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { type PurchaseOrderDetail, getPurchaseOrder } from "@/features/purchase-orders/queries";
import { PURCHASE_ORDER_TYPE_LABELS, PURCHASE_TAX_ROUNDING } from "@/features/purchase-orders/schema";
import { returnedQuantityOf } from "@/features/purchase-returns/queries";
import { RETURN_HANDLING_LABELS, handlingOf } from "@/features/purchase-returns/schema";
import { loadFlowSetting } from "@/features/settings/service";
import { businessToday, formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { sum, summarizeTax, taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "発注の詳細" };

/** 受入時に返した分と、受け入れたあとに返品した分 */
const returnedOf = (line: PurchaseOrderDetail["lines"][number]) =>
  sum(line.receiptLines.flatMap((row) => [row.rejectedQuantity, returnedQuantityOf(row)]));

export default async function PurchaseOrderDetailPage({ params }: PageProps<"/purchase-orders/[id]">) {
  const user = await requirePermission("purchaseOrders.view");
  const order = await findByRouteId(params, getPurchaseOrder);
  const { permissions } = user;
  const { status, supplier } = order;
  const showPrice = canViewMaterialCost(permissions);
  const today = businessToday();
  const isSubcontract = order.type === "SUBCONTRACT";

  return (
    <>
      <PageHeader
        title={order.number}
        description={supplier.name}
        badge={<PurchaseOrderStatusBadge order={order} />}
        trail={[{ label: "発注", href: "/purchase-orders" }]}
        actions={
          <PurchaseOrderActions
            order={order}
            user={user}
            requiresApproval={(await loadFlowSetting(db)).requiresPurchaseApproval}
          />
        }
      />
      {status === "DRAFT" && order.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {order.rejectionReason}</Notice>
      )}
      {order.closeReason && (
        <Notice>
          {status === "CANCELLED" ? "取り消しました。" : "残りの入荷を打ち切りました。"}理由: {order.closeReason}
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="発注の内容"
          items={[
            [
              isSubcontract ? "外注先" : "仕入先",
              <RelatedLink
                key="supplier"
                href={`/suppliers/${order.supplierId}`}
                allowed={permissions.has("suppliers.view")}
              >
                {supplier.name}
              </RelatedLink>,
            ],
            ["区分", PURCHASE_ORDER_TYPE_LABELS[order.type]],
            ["発注日", formatDate(order.orderDate)],
            ...(order.productionOrder
              ? ([
                  [
                    "対象の指示書",
                    <RelatedLink
                      key="production"
                      href={`/production-orders/${order.productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      {order.productionOrder.number} {order.productionOrder.item.name}
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
            ["納入場所", order.deliveryPlace],
            ...(isSubcontract
              ? ([
                  ["支給品", order.suppliedItems],
                  ["加工の指示", order.workInstructions],
                ] as const)
              : []),
            ["備考", order.notes],
          ]}
        />
        <DetailCard
          title="処理の状況"
          items={[
            ["社内メモ", order.internalNotes],
            ["作成者", order.createdBy?.name],
            ["承認の申請者", order.requestedBy?.name],
            [
              "承認",
              order.approvedAt && `${order.approvedBy?.name ?? "システム"}(${formatDateTime(order.approvedAt)})`,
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
            label: "品名",
            value: (line) => (
              <>
                {line.itemId ? (
                  <RelatedLink href={`/materials/${line.itemId}`} allowed={permissions.has("materials.view")}>
                    {line.name}
                  </RelatedLink>
                ) : (
                  line.name
                )}
                {line.operation && (
                  <span className="ml-2 text-xs">
                    <RelatedLink
                      href={`/production-orders/${line.operation.productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      指示書 {line.operation.productionOrder.number}
                    </RelatedLink>
                  </span>
                )}
                {line.requestLine && (
                  <span className="ml-2 text-xs">
                    <RelatedLink
                      href={`/purchase-requests/${line.requestLine.purchaseRequest.id}`}
                      allowed={permissions.has("purchaseRequests.view")}
                    >
                      購買依頼 {line.requestLine.purchaseRequest.number}
                    </RelatedLink>
                  </span>
                )}
                {line.notes && <p className="text-xs text-muted-foreground">{line.notes}</p>}
              </>
            ),
          },
          { label: "材質・仕様", value: (line) => line.specification || "–" },
          {
            label: "納期",
            value: (line) => (
              <span className="inline-flex items-center gap-2">
                {formatDate(line.dueDate)}
                {status === "ORDERED" &&
                  line.receivedQuantity.lt(line.quantity) &&
                  isOverdue(line.dueDate, today) && <StatusBadge tone="danger">納期遅れ</StatusBadge>}
              </span>
            ),
          },
          { label: "発注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          {
            label: "入荷済",
            align: "right",
            value: (line) => <Quantity value={line.receivedQuantity} unit={line.unit} />,
          },
          {
            label: "発注残",
            align: "right",
            value: (line) =>
              status === "ORDERED" ? (
                <Quantity
                  value={line.quantity.sub(line.receivedQuantity)}
                  unit={line.unit}
                  className={line.receivedQuantity.lt(line.quantity) ? "font-bold" : undefined}
                />
              ) : (
                "–"
              ),
          },
          {
            label: "返品",
            align: "right",
            value: (line) => <Quantity value={returnedOf(line)} unit={line.unit} />,
          },
          showPrice && { label: "単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          showPrice && { label: "消費税", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          showPrice && { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        totals={showPrice && documentTotals(summarizeTax(order.lines, PURCHASE_TAX_ROUNDING))}
      />
      {order.receipts.length > 0 && (
        <TableCard
          className="mt-4"
          title="入荷の記録"
          rows={order.receipts}
          rowKey={(row) => row.id}
          empty=""
          columns={[
            {
              label: "入荷番号",
              value: (row) => (
                <RelatedLink href={`/goods-receipts/${row.id}`} allowed={permissions.has("goodsReceipts.view")}>
                  {row.number}
                </RelatedLink>
              ),
            },
            { label: "入荷日", value: (row) => formatDate(row.receiptDate) },
            {
              label: "受け入れた品物",
              className: "whitespace-normal",
              value: (row) =>
                row.lines.map((line) => (
                  <p key={line.id}>
                    {line.purchaseOrderLine.name}{" "}
                    <Quantity value={line.acceptedQuantity} unit={line.purchaseOrderLine.unit} />
                    {!line.rejectedQuantity.isZero() && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        ほかに受入時の返品 {formatDecimal(line.rejectedQuantity)}
                        {line.purchaseOrderLine.unit}
                      </span>
                    )}
                  </p>
                )),
            },
            {
              label: "受け入れたあとの返品",
              value: (row) =>
                row.returns
                  .filter((document) => !document.cancelledAt)
                  .map((document) => (
                    <p key={document.id}>
                      <RelatedLink
                        href={`/goods-receipts/returns/${document.id}`}
                        allowed={permissions.has("goodsReceipts.view")}
                      >
                        {document.number}
                      </RelatedLink>{" "}
                      <span className="text-xs text-muted-foreground">
                        {RETURN_HANDLING_LABELS[handlingOf(document)]}
                      </span>
                    </p>
                  )),
            },
            {
              label: "状態",
              value: (row) =>
                row.cancelledAt ? (
                  <StatusBadge tone="danger">取消</StatusBadge>
                ) : (
                  <StatusBadge tone="success">入荷済</StatusBadge>
                ),
            },
          ]}
        />
      )}
      <DocumentHistory
        targets={[
          { entityType: "purchaseOrder", ids: [order.id] },
          { entityType: "goodsReceipt", ids: order.receipts.map((row) => row.id) },
          { entityType: "purchaseReturn", ids: order.receipts.flatMap((row) => row.returns.map(({ id }) => id)) },
        ]}
        // 変更の内容には金額も含まれる
        showChanges={showPrice}
      />
    </>
  );
}
