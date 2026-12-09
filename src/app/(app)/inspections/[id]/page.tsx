import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { DefectReportsCard } from "@/features/defect-reports/defect-reports-card";
import { limitsText } from "@/features/inspection-standards/columns";
import { defectRateText, passedQuantity } from "@/features/inspections/columns";
import { InspectionActions } from "@/features/inspections/inspection-actions";
import { InspectionResultBadge, InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { getInspection } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS, REJECT_DISPOSITION_LABELS } from "@/features/inspections/schema";
import { formatDate, formatDateTime, formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査の詳細" };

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
        trail={[{ label: "品質検査", href: "/inspections" }]}
        actions={<InspectionActions inspection={inspection} user={user} />}
      />
      {inspection.status === "DRAFT" && inspection.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {inspection.rejectionReason}</Notice>
      )}
      {inspection.status === "CANCELLED" && <Notice>取り消しました。理由: {inspection.cancelReason}</Notice>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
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
            ["判定", <InspectionResultBadge key="result" result={inspection.result} />],
            ["検査数", quantity(inspection.quantity)],
            ["合格", quantity(passedQuantity(inspection))],
            [
              "不合格",
              <span key="defect" className={inspection.defectQuantity.gt(0) ? "font-bold text-destructive" : undefined}>
                {quantity(inspection.defectQuantity)}(不良率 {defectRateText(inspection)}、合格とする上限{" "}
                {formatDecimal(inspection.allowedDefectRate)}%)
              </span>,
            ],
            ...(type === "RECEIVING" && inspection.disposition
              ? ([
                  [
                    "在庫から除く数",
                    `${quantity(inspection.rejectedQuantity)}${inspection.rejectsLot ? "(ロット全体を不合格)" : ""}`,
                  ],
                  [
                    "不合格品の扱い",
                    <span key="disposition">
                      {REJECT_DISPOSITION_LABELS[inspection.disposition]}
                      {inspection.purchaseReturn && (
                        <>
                          {"("}
                          <RelatedLink
                            href={`/goods-receipts/returns/${inspection.purchaseReturn.id}`}
                            allowed={permissions.has("goodsReceipts.view")}
                          >
                            返品 {inspection.purchaseReturn.number}
                          </RelatedLink>
                          {inspection.purchaseReturn.cancelledAt ? " 取消済)" : ")"}
                        </>
                      )}
                    </span>,
                  ],
                ] as const)
              : []),
            [
              "検査基準",
              inspection.standard ? (
                <RelatedLink key="standard" href={`/inspection-standards/${inspection.standard.id}`} allowed>
                  第{inspection.standard.revision}版
                </RelatedLink>
              ) : (
                "決めていない品目"
              ),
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
        className="mt-4"
        title="測定の結果"
        rows={inspection.measurements}
        rowKey={(line) => line.id}
        empty="検査項目はありません。"
        columns={[
          {
            label: "検査項目",
            value: (line) => (
              <>
                {line.name}
                {line.method && <span className="block text-xs text-muted-foreground">{line.method}</span>}
              </>
            ),
          },
          {
            label: "規格・合格の基準",
            className: "whitespace-normal",
            value: (line) => [limitsText(line), line.criteria].filter(Boolean).join(" / ") || "–",
          },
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
          className="mt-4"
          title="不合格の内訳"
          rows={inspection.defects}
          rowKey={(line) => line.id}
          empty=""
          columns={[
            { label: "不良の分類", value: (line) => line.defectCategory.name },
            { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={item.unit} /> },
            { label: "内容", value: (line) => line.notes || "–" },
          ]}
        />
      )}
      <DefectReportsCard
        className="mt-4"
        where={{ inspectionId: inspection.id }}
        create={
          permissions.has("inspections.edit") && inspection.status !== "CANCELLED" && inspection.result !== "PASSED"
            ? `/defect-reports/new?inspection=${inspection.id}`
            : null
        }
      />
    </>
  );
}
