import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { TableCell, TableRow } from "@/components/ui/table";
import { getCostDetail } from "@/features/costs/queries";
import { COST_ELEMENT_LABELS } from "@/features/costs/schema";
import { Variance } from "@/features/costs/variance";
import { operationCost, roundYen } from "@/features/production/cost";
import { ProductionStatusBadge } from "@/features/production/production-status";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { formatCount, formatDecimal, formatYen } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製造原価の詳細" };

export default async function CostDetailPage({ params }: PageProps<"/costs/[id]">) {
  const { permissions } = await requirePermission("costs.view");
  const { order, planned, actual, plannedTotal, actualTotal, unitCost, sales, margin, standardCost, operations, materials } =
    await findByRouteId(params, getCostDetail);
  const { item, salesOrderLine, completedQuantity } = order;
  const isCompleted = order.status === "COMPLETED";

  const breakdown = (Object.keys(COST_ELEMENT_LABELS) as (keyof typeof COST_ELEMENT_LABELS)[]).map((key) => ({
    label: COST_ELEMENT_LABELS[key],
    planned: planned[key],
    actual: actual[key],
  }));

  return (
    <>
      <PageHeader
        title={order.number}
        description={`${item.code} ${item.name}`}
        badge={<ProductionStatusBadge status={order.status} />}
        trail={[{ label: "製造原価", href: "/costs" }]}
      />
      {!isCompleted && order.status !== "CANCELLED" && (
        <Notice>製造が終わっていないため、実際原価はこれまでに登録された分だけです。</Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <TableCard
          title="費目ごとの比較"
          rows={breakdown}
          rowKey={(row) => row.label}
          empty=""
          columns={[
            { label: "費目", value: (row) => row.label },
            { label: "見込み", align: "right", value: (row) => formatYen(row.planned) },
            { label: "実際", align: "right", value: (row) => formatYen(row.actual) },
            {
              label: "差異",
              align: "right",
              value: (row) => <Variance planned={row.planned} actual={row.actual} withRate />,
            },
          ]}
          footer={
            <TableRow>
              <TableCell>合計</TableCell>
              <TableCell className="text-right tabular-nums">{formatYen(plannedTotal)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatYen(actualTotal)}</TableCell>
              <TableCell className="text-right">
                <Variance planned={plannedTotal} actual={actualTotal} withRate />
              </TableCell>
            </TableRow>
          }
        />
        <DetailCard
          title="採算"
          items={[
            [
              "指示書",
              <RelatedLink
                key="order"
                href={`/production-orders/${order.id}`}
                allowed={permissions.has("productionOrders.view")}
              >
                {order.number}
              </RelatedLink>,
            ],
            ["製造数 / 完成数", `${formatDecimal(order.quantity)} / ${formatDecimal(completedQuantity)}${item.unit}`],
            [
              "単位あたり実際原価",
              unitCost &&
                (isCompleted ? (
                  <RelatedLink key="unitCost" href={`/costs/products/${item.id}`} allowed>
                    {formatYen(unitCost)}/{item.unit}(製品の推移)
                  </RelatedLink>
                ) : (
                  `${formatYen(unitCost)}/${item.unit}`
                )),
            ],
            standardCost.gt(0) && ["標準原価", `${formatYen(standardCost)}/${item.unit}`],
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
            [
              "完成数の販売金額",
              sales && `${formatYen(sales.amount)}(税抜${sales.isEstimate ? "、標準販売単価による見積り" : ""})`,
            ],
            ["粗利", margin && isCompleted && `${formatYen(margin.profit)}(${margin.rate})`],
          ]}
        />
      </div>
      <TableCard
        className="mt-4"
        title="工程ごとの時間と金額"
        rows={operations}
        rowKey={(row) => row.operation.id}
        empty="工程はありません。"
        columns={[
          { label: "順", align: "index", value: (row) => row.operation.sequence },
          {
            label: "工程",
            value: ({ operation }) => operation.process.name + (operation.isOutsourced ? "(外注)" : ""),
          },
          {
            label: "予定時間",
            align: "right",
            value: ({ operation }) =>
              operation.isOutsourced ? "–" : `${formatDecimal(operation.plannedMinutes)}分`,
          },
          {
            label: "実績時間",
            align: "right",
            value: ({ operation, minutes }) => (operation.isOutsourced ? "–" : `${formatCount(minutes)}分`),
          },
          {
            label: "見込み",
            align: "right",
            value: ({ operation }) => formatYen(plannedOperationCost(operation, order.quantity)),
          },
          { label: "実際", align: "right", value: (row) => formatYen(row.amount) },
          {
            label: "差異",
            align: "right",
            value: (row) => (
              <Variance planned={plannedOperationCost(row.operation, order.quantity)} actual={row.amount} />
            ),
          },
        ]}
      />
      {order.linksInventory ? (
        <TableCard
          className="mt-4"
          title="部材ごとの数量と金額"
          rows={materials}
          rowKey={(row) => row.material.id}
          empty="部材はありません。"
          columns={[
            { label: "コード", value: ({ material }) => material.item.code },
            { label: "部材", value: ({ material }) => material.item.name },
            {
              label: "必要数",
              align: "right",
              value: ({ material }) => <Quantity value={material.requiredQuantity} unit={material.item.unit} />,
            },
            {
              label: "使った数",
              align: "right",
              value: ({ material }) => <Quantity value={material.issuedQuantity} unit={material.item.unit} />,
            },
            { label: "見込み", align: "right", value: ({ material }) => formatYen(plannedMaterialCost(material)) },
            { label: "実際", align: "right", value: (row) => formatYen(row.amount) },
            {
              label: "差異",
              align: "right",
              value: (row) => <Variance planned={plannedMaterialCost(row.material)} actual={row.amount} />,
            },
          ]}
        />
      ) : (
        <TableCard
          className="mt-4"
          title="材料・部品の発注"
          rows={order.purchaseOrders}
          rowKey={(row) => row.id}
          empty="この製造のための発注がないため、見積の材料費をそのまま実際の材料費としています。"
          columns={[
            {
              label: "発注番号",
              value: (row) => (
                <RelatedLink href={`/purchase-orders/${row.id}`} allowed={permissions.has("purchaseOrders.view")}>
                  {row.number}
                </RelatedLink>
              ),
            },
            { label: "仕入先", value: (row) => row.supplier.name },
            {
              label: "材料・部品",
              className: "whitespace-normal",
              value: (row) => row.lines.map((line) => line.name).join("、"),
            },
            { label: "発注額(税抜)", align: "right", value: (row) => formatYen(row.subtotal) },
            { label: "状態", value: (row) => <PurchaseOrderStatusBadge order={row} /> },
          ]}
        />
      )}
    </>
  );
}

type DetailRow = Awaited<ReturnType<typeof getCostDetail>> & object;

function plannedOperationCost(
  operation: DetailRow["operations"][number]["operation"],
  quantity: DetailRow["order"]["quantity"],
) {
  const cost = operationCost(operation, operation.plannedMinutes, quantity);
  return roundYen(sum([cost.labor, cost.overhead, cost.outsourcing]));
}

const plannedMaterialCost = (material: DetailRow["materials"][number]["material"]) =>
  roundYen(toDecimal(material.requiredQuantity).mul(toDecimal(material.standardCost)));
