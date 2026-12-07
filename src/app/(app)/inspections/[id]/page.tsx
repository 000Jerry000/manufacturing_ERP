import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { passedQuantity } from "@/features/inspections/columns";
import { InspectionActions } from "@/features/inspections/inspection-actions";
import { InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { getInspection } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import { formatDate, formatDateTime, formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査の詳細" };

const limits = (line: { lowerLimit: unknown; upperLimit: unknown; unit: string }) =>
  line.lowerLimit === null && line.upperLimit === null
    ? "–"
    : `${line.lowerLimit ?? ""} 〜 ${line.upperLimit ?? ""} ${line.unit}`;

export default async function InspectionDetailPage({ params }: PageProps<"/inspections/[id]">) {
  const user = await requirePermission("inspections.view");
  const inspection = await findByRouteId(params, getInspection);
  const { item, productionOrder, operation, goodsReceiptLine, type } = inspection;
  const { permissions } = user;
  const quantity = (value: typeof inspection.quantity) => `${formatDecimal(value)}${item.unit}`;
  const isMaterial = item.type === "MATERIAL";

  return (
    <>
      <PageHeader
        title={inspection.number}
        description={`${INSPECTION_TYPE_LABELS[type]} ${item.code} ${item.name}`}
        badge={<InspectionStatusBadge status={inspection.status} />}
        trail={[{ label: "生産管理" }, { label: "品質検査", href: "/inspections" }]}
        actions={<InspectionActions inspection={inspection} user={user} />}
      />
      {inspection.status === "DRAFT" && inspection.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {inspection.rejectionReason}</Notice>
      )}
      {inspection.status === "CANCELLED" && <Notice>取り消しました。理由: {inspection.cancelReason}</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="検査の内容"
          items={[
            [
              "品目",
              <RelatedLink
                key="item"
                href={`/${isMaterial ? "materials" : "products"}/${item.id}`}
                allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
              >
                {item.code} {item.name}
              </RelatedLink>,
            ],
            goodsReceiptLine
              ? [
                  "入荷",
                  <RelatedLink
                    key="receipt"
                    href={`/goods-receipts/${goodsReceiptLine.goodsReceipt.id}`}
                    allowed={permissions.has("goodsReceipts.view")}
                  >
                    {goodsReceiptLine.goodsReceipt.number} {goodsReceiptLine.goodsReceipt.supplier.name}
                  </RelatedLink>,
                ]
              : [
                  "製造指示",
                  productionOrder && (
                    <RelatedLink
                      href={`/production-orders/${productionOrder.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      {productionOrder.number}
                    </RelatedLink>
                  ),
                ],
            ...(operation ? ([["工程", operation.process.name]] as const) : []),
            ...(inspection.warehouse
              ? ([[type === "FINAL" ? "完成品の入庫先" : "材料のある倉庫", inspection.warehouse.name]] as const)
              : []),
            ["検査日", formatDate(inspection.inspectionDate)],
            ["検査した人", inspection.inspector.name],
            ["備考", inspection.notes],
          ]}
        />
        <DetailCard
          title="結果と承認"
          items={[
            ["検査数", quantity(inspection.quantity)],
            ["合格", quantity(passedQuantity(inspection))],
            [
              "不合格",
              <span key="defect" className={inspection.defectQuantity.gt(0) ? "font-bold text-destructive" : undefined}>
                {quantity(inspection.defectQuantity)}
              </span>,
            ],
            ["登録者", inspection.createdBy?.name],
            ["承認の申請者", inspection.requestedBy?.name],
            [
              "承認",
              inspection.approvedAt &&
                `${inspection.approvedBy?.name ?? "システム"}(${formatDateTime(inspection.approvedAt)})`,
            ],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title="測定の結果"
        rows={inspection.measurements}
        rowKey={(line) => line.id}
        empty="検査項目はありません。"
        columns={[
          { label: "検査項目", value: (line) => line.name },
          { label: "規格", value: limits },
          {
            label: "測定値",
            align: "right",
            value: (line) => (line.measuredValue ? <Quantity value={line.measuredValue} unit={line.unit} /> : "–"),
          },
          {
            label: "判定",
            value: (line) => (
              <StatusBadge tone={line.isPassed ? "success" : "danger"}>{line.isPassed ? "合格" : "不合格"}</StatusBadge>
            ),
          },
          { label: "備考", value: (line) => line.notes || "–" },
        ]}
      />
      {inspection.defects.length > 0 && (
        <TableCard
          className="mt-5"
          title="不合格の内訳"
          rows={inspection.defects}
          rowKey={(line) => line.id}
          empty=""
          columns={[
            { label: "不良の種類", value: (line) => DEFECT_TYPE_LABELS[line.type] },
            { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={item.unit} /> },
            { label: "内容", value: (line) => line.notes || "–" },
          ]}
        />
      )}
    </>
  );
}
