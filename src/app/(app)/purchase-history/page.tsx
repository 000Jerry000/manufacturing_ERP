import type { Metadata } from "next";
import { DataList } from "@/components/common/data-list";
import { categoryFilterOptions, listMaterialCategories } from "@/features/categories/queries";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { purchaseHistoryTableColumns } from "@/features/purchase-history/history-table";
import { listPurchaseHistory } from "@/features/purchase-history/queries";
import { PURCHASE_ENTRY_LABELS, purchaseHistoryListSchema } from "@/features/purchase-history/schema";
import { PURCHASE_ORDER_TYPE_LABELS } from "@/features/purchase-orders/schema";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "購買履歴" };

export default async function PurchaseHistoryPage({ searchParams }: PageProps<"/purchase-history">) {
  const { permissions } = await requirePermission("purchaseOrders.view");
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(purchaseHistoryListSchema.parse(await searchParams), showPrice, "date");
  const [{ total, amount, rows }, suppliers, categories] = await Promise.all([
    listPurchaseHistory(params),
    listSupplierOptions(),
    listMaterialCategories(),
  ]);

  return (
    <DataList
      title="購買履歴"
      description="入荷した品物と仕入先への返品を、明細ごとに確認します。単価の動きや納期の遅れも分かります。"
      trail={[{ label: "購買管理" }]}
      path="/purchase-history"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      empty="条件に一致する購買の記録はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "伝票・発注番号、材料コード、品名、仕入先" },
        { type: "select", name: "supplier", label: "仕入先", options: recordFilterOptions(suppliers) },
        { type: "select", name: "type", label: "発注の区分", options: filterOptionsOf(PURCHASE_ORDER_TYPE_LABELS) },
        { type: "select", name: "category", label: "材料の区分", options: categoryFilterOptions(categories) },
        { type: "select", name: "kind", label: "内容", options: filterOptionsOf(PURCHASE_ENTRY_LABELS) },
        { type: "date", name: "from", label: "日付(から)" },
        { type: "date", name: "to", label: "日付(まで)" },
      ]}
      columns={purchaseHistoryTableColumns(permissions, { showItem: true })}
    >
      {showPrice && (
        <p className="mb-3 text-sm text-muted-foreground">
          表示条件に一致する仕入高(税抜、返品を差し引いた額):{" "}
          <span className="font-bold text-foreground tabular-nums">{formatYen(amount)}</span>
        </p>
      )}
    </DataList>
  );
}
