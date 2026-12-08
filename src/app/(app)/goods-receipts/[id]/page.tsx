import { Ban, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { cancelGoodsReceiptAction } from "@/features/goods-receipts/actions";
import { receiptLocationOf } from "@/features/goods-receipts/columns";
import { getGoodsReceipt } from "@/features/goods-receipts/queries";
import { listInspectionsOf } from "@/features/inspections/queries";
import { canViewMaterialCost } from "@/features/items/access";
import { returnableQuantityOf, returnedQuantityOf } from "@/features/purchase-returns/queries";
import { RETURN_HANDLING_LABELS, handlingOf } from "@/features/purchase-returns/schema";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入荷の詳細" };

export default async function GoodsReceiptDetailPage({ params }: PageProps<"/goods-receipts/[id]">) {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const receipt = await findByRouteId(params, getGoodsReceipt);
  const showPrice = canViewMaterialCost(permissions);
  const showInspection = permissions.has("inspections.view");
  const canReturn = receipt.lines.some((line) => line.purchaseOrderLine.itemId && returnableQuantityOf(line).gt(0));
  const isSubcontract = receipt.purchaseOrder.type === "SUBCONTRACT";
  const inspections = showInspection ? await listInspectionsOf({ goodsReceiptId: receipt.id }) : [];

  return (
    <>
      <PageHeader
        title={receipt.number}
        description={receipt.supplier.name}
        badge={
          receipt.cancelledAt ? (
            <StatusBadge tone="danger">取消</StatusBadge>
          ) : (
            <StatusBadge tone="success">入荷済</StatusBadge>
          )
        }
        trail={[{ label: "購買管理" }, { label: "入荷", href: "/goods-receipts" }]}
        actions={
          !receipt.cancelledAt &&
          permissions.has("goodsReceipts.edit") && (
            <>
              <ActionButton
                action={cancelGoodsReceiptAction}
                input={{ id: receipt.id, version: receipt.version }}
                success="入荷を取り消しました"
                dialog={{
                  title: "入荷を取り消す",
                  description:
                    "受け入れた数を在庫から戻し、発注残に戻します。既に使った材料がある場合は取り消せません。",
                  confirmLabel: "取り消す",
                  destructive: true,
                  fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
                }}
              >
                <Ban />
                入荷取消
              </ActionButton>
              {canReturn && (
                <Button variant="outline" asChild>
                  <Link href={`/goods-receipts/returns/new?receipt=${receipt.id}`}>
                    <Undo2 />
                    返品を登録
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />
      {receipt.cancelledAt && (
        <Notice>
          {formatDateTime(receipt.cancelledAt)}に{receipt.cancelledBy?.name ?? "システム"}が取り消しました。理由:{" "}
          {receipt.cancelReason}
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="入荷の内容"
          items={[
            [
              "仕入先",
              <RelatedLink
                key="supplier"
                href={`/suppliers/${receipt.supplierId}`}
                allowed={permissions.has("suppliers.view")}
              >
                {receipt.supplier.name}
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
            ["入荷日", formatDate(receipt.receiptDate)],
            ["納品書番号", receipt.deliveryNoteNumber],
          ]}
        />
        <DetailCard
          title="受け入れ"
          items={[
            ["倉庫", receipt.warehouse.name],
            ["登録者", `${receipt.createdBy?.name ?? "システム"}(${formatDateTime(receipt.createdAt)})`],
            ["備考", receipt.notes],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title={`明細(${receipt.lines.length}行)`}
        rows={receipt.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          {
            label: "品名",
            value: ({ purchaseOrderLine: ordered }) => (
              <>
                {ordered.item ? (
                  <RelatedLink href={`/materials/${ordered.item.id}`} allowed={permissions.has("materials.view")}>
                    {ordered.name}
                  </RelatedLink>
                ) : (
                  ordered.name
                )}
                {ordered.operation && (
                  <span className="ml-2 text-xs">
                    <RelatedLink
                      href={`/production-orders/${ordered.operation.productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      製造指示 {ordered.operation.productionOrder.number}
                    </RelatedLink>
                  </span>
                )}
              </>
            ),
          },
          { label: "材質・仕様", value: (line) => line.purchaseOrderLine.specification || "–" },
          {
            label: "納品数",
            align: "right",
            value: (line) => <Quantity value={line.deliveredQuantity} unit={line.purchaseOrderLine.unit} />,
          },
          {
            label: "返品数",
            align: "right",
            value: (line) => <Quantity value={line.rejectedQuantity} unit={line.purchaseOrderLine.unit} />,
          },
          {
            label: "受入数",
            align: "right",
            value: (line) => (
              <Quantity value={line.acceptedQuantity} unit={line.purchaseOrderLine.unit} className="font-bold" />
            ),
          },
          { label: "返品の理由", value: (line) => line.rejectReason || "–" },
          !isSubcontract && {
            label: "受入後の返品",
            align: "right",
            value: (line) => <Quantity value={returnedQuantityOf(line)} unit={line.purchaseOrderLine.unit} />,
          },
          !isSubcontract && { label: "棚番", value: (line) => receiptLocationOf(receipt, line) || "–" },
          showInspection && {
            label: "受入検査",
            value: (line) =>
              inspections
                .filter((row) => row.goodsReceiptLineId === line.id && row.status !== "CANCELLED")
                .map((row) => (
                  <RelatedLink key={row.id} href={`/inspections/${row.id}`} allowed>
                    {row.number}
                  </RelatedLink>
                )),
          },
          showPrice && { label: "単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          showPrice && { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        footer={
          showPrice && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={7 + (showInspection ? 1 : 0) + (isSubcontract ? 0 : 2)} className="text-right font-normal text-muted-foreground">
                合計(税抜)
              </TableCell>
              <TableCell className="text-right font-bold tabular-nums">{formatYen(receipt.amount)}</TableCell>
            </TableRow>
          )
        }
      />
      {receipt.returns.length > 0 && (
        <TableCard
          className="mt-5"
          title="受け入れたあとの返品"
          rows={receipt.returns}
          rowKey={(row) => row.id}
          empty=""
          columns={[
            {
              label: "返品番号",
              value: (row) => (
                <RelatedLink href={`/goods-receipts/returns/${row.id}`} allowed>
                  {row.number}
                </RelatedLink>
              ),
            },
            { label: "返品日", value: (row) => formatDate(row.returnDate) },
            { label: "返品の理由", value: (row) => row.reason },
            { label: "返品後の扱い", value: (row) => RETURN_HANDLING_LABELS[handlingOf(row)] },
            showPrice && { label: "金額(税抜)", align: "right", value: (row) => formatYen(row.amount) },
            {
              label: "状態",
              value: (row) =>
                row.cancelledAt ? (
                  <StatusBadge tone="danger">取消</StatusBadge>
                ) : (
                  <StatusBadge tone="success">返品済</StatusBadge>
                ),
            },
          ]}
        />
      )}
      <DocumentHistory
        targets={[
          { entityType: "goodsReceipt", ids: [receipt.id] },
          { entityType: "purchaseReturn", ids: receipt.returns.map((row) => row.id) },
        ]}
      />
    </>
  );
}
