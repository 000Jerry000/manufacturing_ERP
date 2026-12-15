import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { StatusBadge } from "@/components/common/status-badge";
import { listGoodsReceipts } from "@/features/goods-receipts/queries";
import { ReceiptNav } from "@/features/goods-receipts/receipt-nav";
import { goodsReceiptListSchema } from "@/features/goods-receipts/schema";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入荷・検収" };

export default async function GoodsReceiptsPage({ searchParams }: PageProps<"/goods-receipts">) {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(goodsReceiptListSchema.parse(await searchParams), showPrice, "number");
  const [{ total, rows }, suppliers, warehouses] = await Promise.all([
    listGoodsReceipts(params),
    listSupplierOptions(),
    listActiveWarehouses(),
  ]);

  return (
    <DataList
      title="入荷・検収"
      description="仕入先から届いた品物の受け入れと、返品の記録です。"
      path="/goods-receipts"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      create={permissions.has("goodsReceipts.edit") && { href: "/goods-receipts/expected", label: "入荷を登録" }}
      empty="条件に一致する入荷はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "入荷番号・発注番号・仕入先・品名" },
        { type: "select", name: "supplier", label: "仕入先", options: recordFilterOptions(suppliers) },
        { type: "select", name: "warehouse", label: "倉庫", options: recordFilterOptions(warehouses) },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: filterOptionsOf({ ACTIVE: "入荷済", RETURNED: "返品あり", CANCELLED: "取消" }),
        },
        { type: "date", name: "from", label: "入荷日(から)" },
        { type: "date", name: "to", label: "入荷日(まで)" },
      ]}
      columns={[
        {
          label: "入荷番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/goods-receipts/${row.id}`}>{row.number}</PrimaryLink>,
        },
        {
          label: "状態",
          value: (row) => (
            <span className="inline-flex gap-1.5">
              {row.cancelledAt ? (
                <StatusBadge tone="danger">取消</StatusBadge>
              ) : (
                <StatusBadge tone="success">入荷済</StatusBadge>
              )}
              {!row.cancelledAt &&
                row.lines.some((line) => !line.rejectedQuantity.isZero() || line.returnLines.length > 0) && (
                  <StatusBadge tone="warning">返品あり</StatusBadge>
                )}
            </span>
          ),
        },
        { label: "入荷日", sortKey: "receiptDate", value: (row) => formatDate(row.receiptDate) },
        { label: "仕入先", value: (row) => row.supplier.name },
        {
          label: "発注番号",
          value: (row) => (
            <RelatedLink
              href={`/purchase-orders/${row.purchaseOrder.id}`}
              allowed={permissions.has("purchaseOrders.view")}
            >
              {row.purchaseOrder.number}
            </RelatedLink>
          ),
        },
        {
          label: "品名",
          className: "max-w-72 truncate",
          value: (row) =>
            row.lines[0]!.purchaseOrderLine.name + (row.lines.length > 1 ? ` ほか${row.lines.length - 1}件` : ""),
        },
        { label: "納品書番号", value: (row) => row.deliveryNoteNumber || "–" },
        showPrice && {
          label: "金額(税抜)",
          sortKey: "amount",
          align: "right",
          value: (row) => formatYen(row.amount),
        },
      ]}
    >
      <ReceiptNav current="/goods-receipts" />
    </DataList>
  );
}
