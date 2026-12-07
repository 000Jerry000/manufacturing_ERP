import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { getPositions } from "@/features/inventory/positions";
import { canViewProductCost } from "@/features/items/access";
import { productSpecification } from "@/features/lookup/options";
import { ProductionOrderActions } from "@/features/production/production-actions";
import { OperationStatusBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { getProductionOrder } from "@/features/production/queries";
import { PRIORITY_LABELS } from "@/features/production/schema";
import { businessToday, formatDate, formatDateTime, formatDecimal, formatYen, toIsoDate } from "@/lib/format";
import { sum } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "製造指示の詳細" };

export default async function ProductionOrderDetailPage({ params }: PageProps<"/production-orders/[id]">) {
  const user = await requirePermission("productionOrders.view");
  const order = await findByRouteId(params, getProductionOrder);
  const { item, status, salesOrderLine } = order;
  const { permissions } = user;
  const positions = new Map(
    (await getPositions(db, { itemIds: order.materials.map((line) => line.itemId) })).map((row) => [row.itemId, row]),
  );
  const isOpen = !["COMPLETED", "CANCELLED"].includes(status);
  const plannedTotal = sum([
    order.plannedMaterialCost,
    order.plannedLaborCost,
    order.plannedOverheadCost,
    order.plannedOutsourcingCost,
  ]);

  return (
    <>
      <PageHeader
        title={order.number}
        description={`${item.code} ${item.name}`}
        badge={
          <>
            <ProductionStatusBadge status={status} />
            <PriorityBadge priority={order.priority} />
          </>
        }
        trail={[{ label: "生産管理" }, { label: "製造指示", href: "/production-orders" }]}
        actions={<ProductionOrderActions order={order} user={user} />}
      />
      {status === "CANCELLED" && <Notice>取り消しました。理由: {order.cancelReason}</Notice>}
      {status === "PLANNED" && toIsoDate(order.plannedStart) < businessToday() && (
        <Notice tone="warning">開始予定日が過ぎていますが、製造指示が発行されていません。</Notice>
      )}
      {isOpen && order.plannedEnd > order.dueDate && (
        <Notice tone="warning">
          完了予定日が、完成が必要な日({formatDate(order.dueDate)})より遅くなっています。
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="製造の内容"
          items={[
            [
              "製品",
              <RelatedLink key="item" href={`/products/${item.id}`} allowed={permissions.has("products.view")}>
                {item.code} {item.name}
              </RelatedLink>,
            ],
            ["図番", item.product && productSpecification(item.product)],
            ["製造数", `${formatDecimal(order.quantity)}${item.unit}`],
            ["完成数", `${formatDecimal(order.completedQuantity)}${item.unit}`],
            [
              "受注",
              salesOrderLine ? (
                <RelatedLink
                  href={`/sales-orders/${salesOrderLine.salesOrder.id}`}
                  allowed={permissions.has("salesOrders.view")}
                >
                  {salesOrderLine.salesOrder.number} {salesOrderLine.salesOrder.customer.name}
                </RelatedLink>
              ) : (
                "在庫用"
              ),
            ],
            ["備考", order.notes],
          ]}
        />
        <DetailCard
          title="予定と実績"
          items={[
            ["予定", `${formatDate(order.plannedStart)} 〜 ${formatDate(order.plannedEnd)}`],
            ["完成が必要な日", formatDate(order.dueDate)],
            ["優先度", PRIORITY_LABELS[order.priority]],
            ["計画の作成者", order.createdBy?.name],
            [
              "製造指示の発行",
              order.releasedAt && `${order.releasedBy?.name ?? "システム"}(${formatDateTime(order.releasedAt)})`,
            ],
            ["製造開始", order.startedAt && formatDateTime(order.startedAt)],
            ["完成", order.completedAt && formatDateTime(order.completedAt)],
            ...(canViewProductCost(permissions)
              ? ([
                  [
                    "見込み原価",
                    `${formatYen(plannedTotal)}\n材料 ${formatYen(order.plannedMaterialCost)} / 労務 ${formatYen(order.plannedLaborCost)} / 経費 ${formatYen(order.plannedOverheadCost)} / 外注 ${formatYen(order.plannedOutsourcingCost)}`,
                  ],
                ] as const)
              : []),
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title="工程"
        rows={order.operations}
        rowKey={(row) => row.id}
        empty="工程はありません。"
        columns={[
          { label: "順", align: "right", value: (row) => row.sequence },
          {
            label: "工程",
            value: (row) => (
              <>
                {row.process.name}
                {row.isOutsourced && (
                  <span className="ml-2">
                    <StatusBadge tone="info">外注</StatusBadge>
                  </span>
                )}
                {row.notes && <span className="block text-xs text-muted-foreground">{row.notes}</span>}
              </>
            ),
          },
          { label: "予定", value: (row) => `${formatDate(row.plannedStart)} 〜 ${formatDate(row.plannedEnd)}` },
          {
            label: "予定時間",
            align: "right",
            value: (row) => (row.isOutsourced ? "–" : `${formatDecimal(row.plannedMinutes)}分`),
          },
          { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
          { label: "不良", align: "right", value: (row) => formatDecimal(row.defectQuantity) },
          {
            label: "外注",
            value: (row) =>
              row.isOutsourced ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {row.supplier?.name ?? "外注先未定"}
                  {row.purchaseOrderLines.map((line) => (
                    <RelatedLink
                      key={line.id}
                      href={`/purchase-orders/${line.purchaseOrder.id}`}
                      allowed={permissions.has("purchaseOrders.view")}
                    >
                      {line.purchaseOrder.number}
                    </RelatedLink>
                  ))}
                </span>
              ) : (
                "–"
              ),
          },
          {
            label: "状態",
            value: (row) => <OperationStatusBadge status={row.status} />,
          },
        ]}
      />
      <TableCard
        className="mt-5"
        title="部材"
        rows={order.materials}
        rowKey={(line) => line.id}
        empty="部材はありません。"
        columns={[
          { label: "コード", value: (line) => line.item.code },
          {
            label: "部材",
            value: (line) => {
              const isMaterial = line.item.type === "MATERIAL";
              return (
                <RelatedLink
                  href={`/${isMaterial ? "materials" : "products"}/${line.itemId}`}
                  allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
                >
                  {line.item.name}
                </RelatedLink>
              );
            },
          },
          {
            label: "必要数",
            align: "right",
            value: (line) => <Quantity value={line.requiredQuantity} unit={line.item.unit} />,
          },
          {
            label: "出庫済",
            align: "right",
            value: (line) => <Quantity value={line.issuedQuantity} unit={line.item.unit} />,
          },
          isOpen && {
            label: "手持ちの在庫",
            align: "right",
            value: (line) => {
              const onHand = positions.get(line.itemId)!.onHand;
              const isShort = onHand.lt(line.requiredQuantity.sub(line.issuedQuantity).toString());
              return (
                <span className="inline-flex items-center gap-2">
                  {isShort && <StatusBadge tone="danger">不足</StatusBadge>}
                  <Quantity value={onHand} unit={line.item.unit} />
                </span>
              );
            },
          },
        ]}
      />
    </>
  );
}
