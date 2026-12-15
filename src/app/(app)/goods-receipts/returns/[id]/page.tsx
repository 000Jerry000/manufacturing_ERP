import { Ban } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewMaterialCost } from "@/features/items/access";
import { cancelPurchaseReturnAction } from "@/features/purchase-returns/actions";
import { getPurchaseReturn } from "@/features/purchase-returns/queries";
import { RETURN_HANDLING_LABELS, handlingOf } from "@/features/purchase-returns/schema";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "返品の詳細" };

export default async function PurchaseReturnDetailPage({ params }: PageProps<"/goods-receipts/returns/[id]">) {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const document = await findByRouteId(params, getPurchaseReturn);
  const { goodsReceipt: receipt } = document;
  const showPrice = canViewMaterialCost(permissions);

  return (
    <>
      <PageHeader
        title={document.number}
        description={document.supplier.name}
        badge={
          document.cancelledAt ? (
            <StatusBadge tone="danger">取消</StatusBadge>
          ) : (
            <StatusBadge tone="success">返品済</StatusBadge>
          )
        }
        trail={[
          { label: "入荷・検収", href: "/goods-receipts" },
          { label: "仕入先への返品", href: "/goods-receipts/returns" },
        ]}
        actions={
          !document.cancelledAt &&
          !document.inspection &&
          permissions.has("goodsReceipts.edit") && (
            <ActionButton
              action={cancelPurchaseReturnAction}
              input={{ id: document.id, version: document.version }}
              success="返品を取り消しました"
              dialog={{
                title: "返品を取り消す",
                description: document.isReplacement
                  ? "返品した分を在庫に戻し、発注残から除きます。代替品を受け入れたあとは取り消せません。"
                  : "返品した分を在庫に戻します。",
                confirmLabel: "取り消す",
                destructive: true,
                fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
              }}
            >
              <Ban />
              返品取消
            </ActionButton>
          )
        }
      />
      {document.cancelledAt && (
        <Notice>
          {formatDateTime(document.cancelledAt)}に{document.cancelledBy?.name ?? "システム"}が取り消しました。理由:{" "}
          {document.cancelReason}
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="返品の内容"
          items={[
            [
              "仕入先",
              <RelatedLink
                key="supplier"
                href={`/suppliers/${document.supplierId}`}
                allowed={permissions.has("suppliers.view")}
              >
                {document.supplier.name}
              </RelatedLink>,
            ],
            ["返品日", formatDate(document.returnDate)],
            ["返品の理由", document.reason],
            ["返品後の扱い", RETURN_HANDLING_LABELS[handlingOf(document)]],
            ...(document.inspection
              ? ([
                  [
                    "受入検査",
                    <RelatedLink
                      key="inspection"
                      href={`/inspections/${document.inspection.id}`}
                      allowed={permissions.has("inspections.view")}
                    >
                      {document.inspection.number}(検査の承認で返品。取り消す場合は検査を取り消します)
                    </RelatedLink>,
                  ],
                ] as const)
              : []),
          ]}
        />
        <DetailCard
          title="元の取引"
          items={[
            [
              "入荷",
              <RelatedLink key="receipt" href={`/goods-receipts/${receipt.id}`} allowed>
                {receipt.number}
              </RelatedLink>,
            ],
            [
              "発注",
              <RelatedLink
                key="order"
                href={`/purchase-orders/${receipt.purchaseOrder.id}`}
                allowed={permissions.has("purchaseOrders.view")}
              >
                {receipt.purchaseOrder.number}
              </RelatedLink>,
            ],
            ["倉庫", document.warehouse.name],
            ["登録者", `${document.createdBy?.name ?? "システム"}(${formatDateTime(document.createdAt)})`],
            ["備考", document.notes],
          ]}
        />
      </div>
      <TableCard
        className="mt-4"
        title={`明細(${document.lines.length}行)`}
        rows={document.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          {
            label: "材料",
            value: ({ goodsReceiptLine: { purchaseOrderLine: ordered } }) => (
              <RelatedLink href={`/materials/${ordered.itemId}`} allowed={permissions.has("materials.view")}>
                <span className="mr-2 tabular-nums">{ordered.item?.code}</span>
                {ordered.name}
              </RelatedLink>
            ),
          },
          { label: "材質・仕様", value: (line) => line.goodsReceiptLine.purchaseOrderLine.specification || "–" },
          {
            label: "返品数",
            align: "right",
            value: (line) => (
              <Quantity
                value={line.quantity}
                unit={line.goodsReceiptLine.purchaseOrderLine.unit}
                className="font-bold"
              />
            ),
          },
          showPrice && { label: "入荷時の単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          showPrice && { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        totals={showPrice && [{ label: "合計(税抜)", value: formatYen(document.amount), isStrong: true }]}
      />
      <DocumentHistory targets={[{ entityType: "purchaseReturn", ids: [document.id] }]} showChanges />
    </>
  );
}
