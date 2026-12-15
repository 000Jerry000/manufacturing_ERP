import { CalendarPlus, ClipboardList, PackageCheck, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { getPositions } from "@/features/inventory/positions";
import { setLineFromStockAction } from "@/features/production/actions";
import { PlanNav } from "@/features/production/plan-nav";
import { listOpenOrderLines } from "@/features/production/queries";
import { arrangementOf } from "@/features/production/schema";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "受注の手配" };

export default async function PlanOrdersPage() {
  const { permissions } = await requirePermission("productionPlans.view");
  const lines = await listOpenOrderLines();
  const positions = new Map(
    (await getPositions(db, { itemIds: lines.map((line) => line.itemId) })).map((row) => [row.itemId, row]),
  );
  const canEdit = permissions.has("productionPlans.edit");
  const today = businessToday();
  const waiting = lines.filter((line) => line.unplanned.gt(0));
  const arranged = lines.filter((line) => line.unplanned.isZero());

  type Line = (typeof lines)[number];
  const isDirect = (line: Line) => !line.salesOrder.linksInventory || (line.quotationLine?._count.processes ?? 0) > 0;
  const orderLink = (line: Line) => (
    <RelatedLink href={`/sales-orders/${line.salesOrder.id}`} allowed={permissions.has("salesOrders.view")}>
      {line.salesOrder.number}
    </RelatedLink>
  );
  const product = (line: Line) => (
    <RelatedLink href={`/products/${line.itemId}`} allowed={permissions.has("products.view")}>
      <span className="mr-2 tabular-nums">{line.item.code}</span>
      {line.name}
    </RelatedLink>
  );
  const dueDate = (line: Line) => (
    <span className="inline-flex items-center gap-2">
      {formatDate(line.dueDate)}
      {toIsoDate(line.dueDate) < today && <StatusBadge tone="danger">納期遅れ</StatusBadge>}
    </span>
  );

  return (
    <>
      <PageHeader
        title="受注の手配"
        description="確定した受注を、生産するか在庫から出荷するかを決めます。"
      trail={[{ label: "生産計画", href: "/production-plans" }]}
        />
      <PlanNav current="/production-plans/orders" />
      <TableCard
        title={`手配が必要な受注(${waiting.length}件)`}
        rows={waiting}
        rowKey={(line) => line.id}
        empty="手配が必要な受注はありません。"
        columns={[
          { label: "納期", value: dueDate },
          { label: "受注番号", value: orderLink },
          { label: "得意先", value: (line) => line.salesOrder.customer.name },
          { label: "製品", value: product },
          { label: "受注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          {
            label: "未手配",
            align: "right",
            value: (line) => <Quantity value={line.unplanned} unit={line.unit} className="font-bold" />,
          },
          {
            label: "使える在庫",
            align: "right",
            value: (line) => <Quantity value={positions.get(line.itemId)!.available} unit={line.unit} />,
          },
          canEdit && {
            label: "手配",
            align: "right",
            value: (line) => (
              <div className="flex justify-end gap-2">
                {line.salesOrder.linksInventory &&
                  line.productionOrders.length === 0 &&
                  positions.get(line.itemId)!.available.gte(line.quantity.sub(line.shippedQuantity).toString()) && (
                    <ActionButton
                      action={setLineFromStockAction}
                      input={{ id: line.id, fromStock: true }}
                      size="sm"
                      success="在庫から出荷することにしました"
                    >
                      <PackageCheck />
                      在庫から出荷
                    </ActionButton>
                  )}
                {isDirect(line) ? (
                  <Button size="sm" asChild>
                    <Link href={arrangementOf(line.id, true).href}>
                      <ClipboardList />
                      指示書を作成
                    </Link>
                  </Button>
                ) : line.item.product && line.item.product.routings.length > 0 ? (
                  <Button size="sm" asChild>
                    <Link href={`/production-plans/new?line=${line.id}`}>
                      <CalendarPlus />
                      計画を作成
                    </Link>
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/products/${line.itemId}/routing`}>工程を登録</Link>
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      <TableCard
        className="mt-4"
        title={`手配済みの受注(${arranged.length}件)`}
        rows={arranged}
        rowKey={(line) => line.id}
        empty="手配済みで、出荷を待っている受注はありません。"
        columns={[
          { label: "納期", value: dueDate },
          { label: "受注番号", value: orderLink },
          { label: "得意先", value: (line) => line.salesOrder.customer.name },
          { label: "製品", value: product },
          { label: "受注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          {
            label: "出荷済",
            align: "right",
            value: (line) => <Quantity value={line.shippedQuantity} unit={line.unit} />,
          },
          {
            label: "手配の内容",
            value: (line) =>
              line.fromStock ? (
                <span className="inline-flex items-center gap-2">
                  在庫から出荷
                  {canEdit && (
                    <ActionButton
                      action={setLineFromStockAction}
                      input={{ id: line.id, fromStock: false }}
                      size="sm"
                      variant="ghost"
                      success="手配を取り消しました"
                    >
                      <Undo2 />
                      取り消す
                    </ActionButton>
                  )}
                </span>
              ) : (
                <span className="inline-flex flex-wrap gap-x-3">
                  {line.productionOrders.map((order) => (
                    <RelatedLink
                      key={order.id}
                      href={`/production-orders/${order.id}`}
                      allowed={permissions.has("productionOrders.view")}
                    >
                      {order.number}
                    </RelatedLink>
                  ))}
                </span>
              ),
          },
        ]}
      />
    </>
  );
}
