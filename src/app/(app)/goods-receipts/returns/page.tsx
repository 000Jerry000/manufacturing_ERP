import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { StatusBadge } from "@/components/common/status-badge";
import { ReceiptNav } from "@/features/goods-receipts/receipt-nav";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { listPurchaseReturns } from "@/features/purchase-returns/queries";
import { RETURN_HANDLING_LABELS, handlingOf, purchaseReturnListSchema } from "@/features/purchase-returns/schema";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先への返品" };

export default async function PurchaseReturnsPage({ searchParams }: PageProps<"/goods-receipts/returns">) {
  const { permissions } = await requirePermission("goodsReceipts.view");
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(purchaseReturnListSchema.parse(await searchParams), showPrice, "number");
  const [{ total, rows }, suppliers] = await Promise.all([listPurchaseReturns(params), listSupplierOptions()]);

  return (
    <DataList
      title="仕入先への返品"
      description="受け入れたあとに見つかった不良などで、仕入先へ返した記録です。返品は入荷の詳細から登録します。"
      trail={[{ label: "入荷・検収", href: "/goods-receipts" }]}
      path="/goods-receipts/returns"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      empty="条件に一致する返品はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "返品・入荷・発注番号、品名、理由" },
        { type: "select", name: "supplier", label: "仕入先", options: recordFilterOptions(suppliers) },
        {
          type: "select",
          name: "handling",
          label: "返品後の扱い",
          options: filterOptionsOf(RETURN_HANDLING_LABELS),
        },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: filterOptionsOf({ ACTIVE: "返品済", CANCELLED: "取消" }),
        },
        { type: "date", name: "from", label: "返品日(から)" },
        { type: "date", name: "to", label: "返品日(まで)" },
      ]}
      columns={[
        {
          label: "返品番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/goods-receipts/returns/${row.id}`}>{row.number}</PrimaryLink>,
        },
        {
          label: "状態",
          value: (row) =>
            row.cancelledAt ? (
              <StatusBadge tone="danger">取消</StatusBadge>
            ) : (
              <StatusBadge tone="success">返品済</StatusBadge>
            ),
        },
        { label: "返品日", sortKey: "returnDate", value: (row) => formatDate(row.returnDate) },
        { label: "仕入先", value: (row) => row.supplier.name },
        {
          label: "入荷番号",
          value: (row) => (
            <RelatedLink href={`/goods-receipts/${row.goodsReceipt.id}`} allowed>
              {row.goodsReceipt.number}
            </RelatedLink>
          ),
        },
        {
          label: "品名",
          className: "max-w-56 truncate",
          value: ({ lines }) =>
            lines[0]!.goodsReceiptLine.purchaseOrderLine.name + (lines.length > 1 ? ` ほか${lines.length - 1}件` : ""),
        },
        { label: "返品の理由", className: "max-w-44 truncate", value: (row) => row.reason },
        { label: "返品後の扱い", value: (row) => RETURN_HANDLING_LABELS[handlingOf(row)] },
        showPrice && {
          label: "金額(税抜)",
          sortKey: "amount",
          align: "right",
          value: (row) => formatYen(row.amount),
        },
      ]}
    >
      <ReceiptNav current="/goods-receipts/returns" />
    </DataList>
  );
}
