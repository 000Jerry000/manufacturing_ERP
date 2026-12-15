import { PackagePlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataList } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { listExpectedLines } from "@/features/goods-receipts/queries";
import { ReceiptNav } from "@/features/goods-receipts/receipt-nav";
import { EXPECTED_DUE_LABELS, expectedReceiptListSchema } from "@/features/goods-receipts/schema";
import { PURCHASE_ORDER_TYPE_LABELS } from "@/features/purchase-orders/schema";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入荷予定" };

export default async function ExpectedReceiptsPage({ searchParams }: PageProps<"/goods-receipts/expected">) {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const params = expectedReceiptListSchema.parse(await searchParams);
  const [{ total, rows }, suppliers] = await Promise.all([listExpectedLines(params), listSupplierOptions()]);
  const today = businessToday();

  return (
    <DataList
      title="入荷予定"
      description="発注済で、まだ届いていない品物です。届いたら入荷を登録します。"
      trail={[{ label: "入荷・検収", href: "/goods-receipts" }]}
      path="/goods-receipts/expected"
      params={params}
      total={total}
      rows={rows}
      rowKey={(line) => line.id}
      rowName={(line) => `${line.purchaseOrder.number} ${line.name}`}
      empty="条件に一致する入荷の予定はありません。"
      filters={[
        { type: "text", name: "q", label: "発注番号・仕入先・材料コード・品名" },
        { type: "select", name: "supplier", label: "仕入先", options: recordFilterOptions(suppliers) },
        { type: "select", name: "type", label: "区分", options: filterOptionsOf(PURCHASE_ORDER_TYPE_LABELS) },
        { type: "select", name: "due", label: "納期", options: filterOptionsOf(EXPECTED_DUE_LABELS) },
      ]}
      columns={[
        {
          label: "納期",
          sortKey: "dueDate",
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
          sortKey: "number",
          value: (line) => (
            <RelatedLink
              href={`/purchase-orders/${line.purchaseOrder.id}`}
              allowed={permissions.has("purchaseOrders.view")}
            >
              {line.purchaseOrder.number}
            </RelatedLink>
          ),
        },
        { label: "仕入先", sortKey: "supplier", className: "max-w-44 truncate", value: (line) => line.purchaseOrder.supplier.name },
        {
          label: "品名",
          value: (line) => (
            <>
              {line.name}
              {line.specification && <p className="text-xs text-muted-foreground">{line.specification}</p>}
            </>
          ),
        },
        { label: "発注数", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
        {
          label: "入荷済",
          align: "right",
          value: (line) => <Quantity value={line.receivedQuantity} unit={line.unit} />,
        },
        {
          label: "発注残",
          align: "right",
          value: (line) => (
            <Quantity value={line.quantity.sub(line.receivedQuantity)} unit={line.unit} className="font-bold" />
          ),
        },
        permissions.has("goodsReceipts.edit") && {
          label: "操作",
          align: "action",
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
    >
      <ReceiptNav current="/goods-receipts/expected" />
    </DataList>
  );
}
