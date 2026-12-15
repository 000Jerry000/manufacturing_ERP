import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { StatTiles } from "@/components/common/stat-tiles";
import { getActualCosts } from "@/features/costs/queries";
import { canApproveInspection } from "@/features/inspections/access";
import { passedQuantity } from "@/features/inspections/columns";
import { listInspectionsOf } from "@/features/inspections/queries";
import { getPositions } from "@/features/inventory/positions";
import { canViewProductCost } from "@/features/items/access";
import { CompletionForm } from "@/features/production/completion-form";
import { roundYen, totalCost } from "@/features/production/cost";
import { materialChoices } from "@/features/production/materials";
import { getProductionOrder } from "@/features/production/queries";
import { formatDate, formatDecimal, formatYen } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "完成の登録" };

export default async function CompleteProductionPage({ params }: PageProps<"/production-orders/[id]/complete">) {
  const user = await requirePermission("inspections.approve");
  const order = await findByRouteId(params, getProductionOrder);
  const path = `/production-orders/${order.id}`;
  const inspections = await listInspectionsOf({ productionOrderId: order.id });
  const inspection = inspections.find((row) => row.type === "FINAL" && row.status === "PENDING");
  // 最終検査の申請がないものと、自分が申請したものは、ここでは完成にできない
  if (!inspection || !canApproveInspection(inspection, user)) redirect(path);

  const { item, salesOrderLine } = order;
  const passed = passedQuantity(inspection);
  // 在庫と連動しない指示書では、部材も完成品も在庫を動かさない
  const used = order.linksInventory ? order.materials : [];
  const { materials, defaults } = await materialChoices(used);
  const positions = await getPositions(db, { itemIds: [item.id, ...used.map((line) => line.itemId)] });
  const positionOf = (itemId: string) => positions.find((row) => row.itemId === itemId)!;
  const product = positionOf(item.id);
  const cost = totalCost((await getActualCosts(db, [order.id])).get(order.id)!);
  const remainingCost = sum(
    used.map((line, index) =>
      toDecimal(defaults[index]!.quantity || "0").mul(positionOf(line.itemId).unitCost),
    ),
  );
  const produced = salesOrderLine
    ? sum(
        (
          await db.productionOrder.findMany({
            where: { salesOrderLineId: salesOrderLine.id, status: "COMPLETED" },
            select: { completedQuantity: true },
          })
        ).map((row) => row.completedQuantity),
      )
    : null;
  const withUnit = (value: Parameters<typeof formatDecimal>[0]) => `${formatDecimal(value)}${item.unit}`;
  const showCost = canViewProductCost(user.permissions);
  const expected = cost.add(remainingCost);

  return (
    <>
      <PageHeader
        title="完成の登録"
        description={`${order.number} ${item.code} ${item.name}`}
        trail={[
          { label: "指示書", href: "/production-orders" },
          { label: order.number, href: path },
        ]}
      />
      <StatTiles
        stats={[
          { label: "製造数", value: withUnit(order.quantity) },
          {
            label: "完成数(最終検査の合格)",
            value: withUnit(passed),
            note: inspection.defectQuantity.gt(0) ? `不合格 ${withUnit(inspection.defectQuantity)}` : "不合格はありません",
          },
          order.linksInventory && {
            label: "入庫したあとの在庫",
            value: withUnit(product.onHand.add(passed)),
            note: `いまの在庫 ${withUnit(product.onHand)} / 入庫先 ${inspection.warehouse?.name ?? ""}`,
          },
          showCost && {
            label: "実際原価の見込み",
            value: formatYen(expected),
            note: passed.gt(0)
              ? `1${item.unit}あたり ${formatYen(roundYen(expected.div(passed)))} / 標準原価 ${formatYen(item.standardCost)}`
              : "完成品がないため、1個あたりの原価は計算しません",
          },
        ]}
      />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="最終検査"
          items={[
            [
              "検査番号",
              <RelatedLink key="inspection" href={`/inspections/${inspection.id}`} allowed>
                {inspection.number}
              </RelatedLink>,
            ],
            ["検査日", formatDate(inspection.inspectionDate)],
            ["検査した人", inspection.inspector.name],
            ["承認の申請者", inspection.requestedBy?.name],
            ["備考", inspection.notes],
          ]}
        />
        <DetailCard
          title="受注の進み具合"
          items={
            salesOrderLine && produced
              ? [
                  [
                    "受注",
                    <RelatedLink
                      key="order"
                      href={`/sales-orders/${salesOrderLine.salesOrder.id}`}
                      allowed={user.permissions.has("salesOrders.view")}
                    >
                      {salesOrderLine.salesOrder.number} {salesOrderLine.salesOrder.customer.name}
                    </RelatedLink>,
                  ],
                  ["納期", formatDate(salesOrderLine.dueDate)],
                  ["受注数", withUnit(salesOrderLine.quantity)],
                  ["完成数", `${withUnit(produced)} → ${withUnit(produced.add(passed))}`],
                ]
              : [["受注", "在庫用の生産のため、受注はありません"]]
          }
        />
      </div>
      <CompletionForm
        orderId={order.id}
        materials={materials}
        defaultValues={{ id: inspection.id, version: inspection.version, lines: defaults }}
      />
      <p className="mt-3 text-sm text-muted-foreground">
        {order.linksInventory
          ? "登録すると、最終検査を承認し、部材の消費、完成品の入庫、指示書の完成、実際原価の確定を、まとめて行います。在庫が足りないなどで1つでも失敗したときは、どれも反映しません。"
          : "登録すると、最終検査を承認し、指示書の完成と実際原価の確定を、まとめて行います。在庫と連動しない指示書のため、在庫は変わりません。"}
      </p>
    </>
  );
}
