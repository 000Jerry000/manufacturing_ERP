import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewMaterialCost } from "@/features/items/access";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { PurchaseRequestActions } from "@/features/purchase-requests/purchase-request-actions";
import { activeOrderLine, getPurchaseRequest, requestProgress } from "@/features/purchase-requests/queries";
import { RequestProgressBadge } from "@/features/purchase-requests/request-progress-badge";
import { PURCHASE_REQUEST_SOURCE_LABELS } from "@/features/purchase-requests/schema";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "購買依頼の詳細" };

export default async function PurchaseRequestDetailPage({ params }: PageProps<"/purchase-requests/[id]">) {
  const user = await requirePermission("purchaseRequests.view");
  const request = await findByRouteId(params, getPurchaseRequest);
  const { permissions } = user;
  const { status } = request;
  const showPrice = canViewMaterialCost(permissions);

  return (
    <>
      <PageHeader
        title={request.number}
        description={request.purpose}
        badge={<RequestProgressBadge progress={requestProgress(request)} />}
        trail={[{ label: "購買依頼", href: "/purchase-requests" }]}
        actions={<PurchaseRequestActions request={request} user={user} />}
      />
      {status === "DRAFT" && request.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {request.rejectionReason}</Notice>
      )}
      {request.closeReason && (
        <Notice>
          {status === "CANCELLED" ? "取り消しました。" : "残りの明細を打ち切りました。"}理由: {request.closeReason}
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="依頼の内容"
          items={[
            ["使い道・理由", request.purpose],
            ...(request.productionOrder
              ? ([
                  [
                    "製造指示",
                    <RelatedLink
                      key="production"
                      href={`/production-orders/${request.productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      {request.productionOrder.number} {request.productionOrder.item.name}
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
            ["依頼日", formatDate(request.requestDate)],
            ["依頼部署", request.department?.name],
            ["備考", request.notes],
          ]}
        />
        <DetailCard
          title="処理の状況"
          items={[
            ["作成の方法", PURCHASE_REQUEST_SOURCE_LABELS[request.source]],
            ["依頼者", request.createdBy?.name],
            ["承認の申請者", request.requestedBy?.name],
            [
              "承認",
              request.approvedAt &&
                `${request.approvedBy?.name ?? "システム"}(${formatDateTime(request.approvedAt)})`,
            ],
          ]}
        />
      </div>
      <TableCard
        className="mt-4"
        title={`明細(${request.lines.length}行)`}
        rows={request.lines}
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
                {line.notes && <p className="text-xs text-muted-foreground">{line.notes}</p>}
              </>
            ),
          },
          { label: "材質・仕様", value: (line) => line.specification || "–" },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          showPrice && { label: "見込みの単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          showPrice && { label: "見込みの金額", align: "right", value: (line) => formatYen(line.amount) },
          { label: "希望納期", value: (line) => formatDate(line.desiredDate) },
          { label: "希望の仕入先", value: (line) => line.supplier?.name ?? "–" },
          {
            label: "発注",
            value: (line) => {
              const order = activeOrderLine(line)?.purchaseOrder;
              if (!order) return status === "CLOSED" ? "発注しない" : "–";
              return (
                <span className="inline-flex items-center gap-2">
                  <RelatedLink href={`/purchase-orders/${order.id}`} allowed={permissions.has("purchaseOrders.view")}>
                    {order.number}
                  </RelatedLink>
                  <PurchaseOrderStatusBadge order={order} />
                </span>
              );
            },
          },
        ]}
        totals={showPrice && [{ label: "見込みの合計(税抜)", value: formatYen(request.totalAmount), isStrong: true }]}
      />
      <DocumentHistory
        targets={[{ entityType: "purchaseRequest", ids: [request.id] }]}
        // 明細の変更には単価も含まれる
        showChanges={showPrice}
      />
    </>
  );
}
