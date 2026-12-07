import { PackagePlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { listExpectedLines } from "@/features/goods-receipts/queries";
import { ReceiptNav } from "@/features/goods-receipts/receipt-nav";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入荷予定" };

export default async function ExpectedReceiptsPage() {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const lines = await listExpectedLines();
  const today = businessToday();

  return (
    <>
      <PageHeader
        title="入荷"
        description="発注済で、まだ届いていない品物です。届いたら入荷を登録します。"
        trail={[{ label: "購買管理" }]}
      />
      <ReceiptNav current="/goods-receipts/expected" />
      <TableCard
        title={`入荷予定(${lines.length}件)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="入荷を待っている発注はありません。"
        columns={[
          {
            label: "納期",
            value: (line) => (
              <span className="inline-flex items-center gap-2">
                {formatDate(line.dueDate)}
                {isOverdue(line.dueDate, today) ? (
                  <StatusBadge tone="danger">納期遅れ</StatusBadge>
                ) : (
                  toIsoDate(line.dueDate) === today && <StatusBadge tone="info">本日</StatusBadge>
                )}
              </span>
            ),
          },
          {
            label: "発注番号",
            value: (line) => (
              <RelatedLink
                href={`/purchase-orders/${line.purchaseOrder.id}`}
                allowed={permissions.has("purchaseOrders.view")}
              >
                {line.purchaseOrder.number}
              </RelatedLink>
            ),
          },
          { label: "仕入先", value: (line) => line.purchaseOrder.supplier.name },
          {
            label: "品名",
            value: (line) => (
              <>
                {line.name}
                {line.specification && (
                  <span className="ml-2 text-xs text-muted-foreground">{line.specification}</span>
                )}
              </>
            ),
          },
          { label: "発注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          {
            label: "発注残",
            align: "right",
            value: (line) => (
              <Quantity value={line.quantity.sub(line.receivedQuantity)} unit={line.unit} className="font-bold" />
            ),
          },
          permissions.has("goodsReceipts.edit") && {
            label: "登録",
            align: "right",
            value: (line) => (
              <Button size="sm" asChild>
                <Link href={`/goods-receipts/new?order=${line.purchaseOrder.id}`}>
                  <PackagePlus />
                  入荷を登録
                </Link>
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
