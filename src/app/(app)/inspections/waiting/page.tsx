import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { InspectionNav } from "@/features/inspections/inspection-nav";
import { listOrdersToInspect, listReceiptsToInspect } from "@/features/inspections/queries";
import { PriorityBadge } from "@/features/production/production-status";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査待ち" };

export default async function WaitingInspectionsPage() {
  const { permissions } = await requirePermission("inspections.view");
  const orders = await listOrdersToInspect();
  const receipts = await listReceiptsToInspect();
  const canEdit = permissions.has("inspections.edit");

  return (
    <>
      <PageHeader
        title="検査待ち"
        description="これから検査する製品と材料です。工程内検査は、製造指示の工程から登録します。"
      trail={[{ label: "品質検査", href: "/inspections" }]}
        />
      <InspectionNav current="/inspections/waiting" />
      <TableCard
        title={`最終検査待ち(${orders.length}件)`}
        rows={orders}
        rowKey={(row) => row.id}
        empty="最終検査を待つ製造指示はありません。"
        columns={[
          {
            label: "製造番号",
            value: (row) => (
              <span className="inline-flex items-center gap-2">
                <RelatedLink
                  href={`/production-orders/${row.id}`}
                  allowed={permissions.has("productionOrders.view")}
                >
                  {row.number}
                </RelatedLink>
                <PriorityBadge priority={row.priority} />
              </span>
            ),
          },
          { label: "製品", value: (row) => `${row.item.code} ${row.item.name}` },
          { label: "得意先", value: (row) => row.salesOrderLine?.salesOrder.customer.name ?? "在庫用" },
          {
            label: "検査する数",
            align: "right",
            value: (row) => <Quantity value={row.operations[0]!.goodQuantity} unit={row.item.unit} />,
          },
          { label: "完成が必要な日", value: (row) => formatDate(row.dueDate) },
          canEdit && {
            label: "操作",
            align: "action",
            value: (row) => (
              <Button size="sm" asChild>
                <Link href={`/inspections/new?order=${row.id}`}>最終検査を登録</Link>
              </Button>
            ),
          },
        ]}
      />
      <TableCard
        className="mt-4"
        title={`受入検査をしていない材料(${receipts.length}件)`}
        rows={receipts}
        rowKey={(row) => row.id}
        empty="最近30日の入荷は、すべて受入検査を登録しています。"
        columns={[
          { label: "入荷日", value: (row) => formatDate(row.goodsReceipt.receiptDate) },
          {
            label: "入荷番号",
            value: (row) => (
              <RelatedLink
                href={`/goods-receipts/${row.goodsReceipt.id}`}
                allowed={permissions.has("goodsReceipts.view")}
              >
                {row.goodsReceipt.number}
              </RelatedLink>
            ),
          },
          { label: "仕入先", value: (row) => row.goodsReceipt.supplier.name },
          {
            label: "材料",
            value: ({ purchaseOrderLine }) => `${purchaseOrderLine.item!.code} ${purchaseOrderLine.item!.name}`,
          },
          {
            label: "受入数",
            align: "right",
            value: (row) => <Quantity value={row.acceptedQuantity} unit={row.purchaseOrderLine.unit} />,
          },
          {
            label: "検査基準",
            value: ({ standard }) =>
              standard ? (
                <RelatedLink href={`/inspection-standards/${standard.id}`} allowed>
                  第{standard.revision}版
                </RelatedLink>
              ) : (
                <span className="text-muted-foreground">なし(検査は任意)</span>
              ),
          },
          canEdit && {
            label: "操作",
            align: "action",
            value: (row) => (
              <Button size="sm" variant="outline" asChild>
                <Link href={`/inspections/new?receipt=${row.id}`}>受入検査を登録</Link>
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
