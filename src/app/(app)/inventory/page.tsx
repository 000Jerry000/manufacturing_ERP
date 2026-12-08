import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { listInventory, stockValueOf } from "@/features/inventory/queries";
import { STOCK_STATUS_LABELS, inventoryListSchema } from "@/features/inventory/schema";
import { StockStatus } from "@/features/inventory/stock-status";
import { canViewStockCost } from "@/features/items/access";
import { filterOptionsOf } from "@/lib/fields";
import { formatDecimal, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "在庫照会" };

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const { permissions } = await requirePermission("inventory.view");
  const params = inventoryListSchema.parse(await searchParams);
  const rows = await listInventory(params, permissions);
  const showCost = canViewStockCost(permissions, "MATERIAL") || canViewStockCost(permissions, "PRODUCT");
  const start = (params.page - 1) * params.size;

  return (
    <DataList
      title="在庫照会"
      description="手持ちの在庫と、引当や発注残を反映した見通しを確認します。"
      trail={[{ label: "在庫管理" }]}
      path="/inventory"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => row.itemId}
      empty="条件に一致する品目はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・品名" },
        {
          type: "select",
          name: "type",
          label: "種類",
          options: [
            { value: "ALL", label: "すべて" },
            { value: "MATERIAL", label: "材料" },
            { value: "PRODUCT", label: "製品・半製品" },
          ],
        },
        {
          type: "select",
          name: "status",
          label: "在庫の状況",
          options: filterOptionsOf(STOCK_STATUS_LABELS),
        },
      ]}
      columns={[
        {
          label: "コード",
          sortKey: "code",
          value: (row) => <PrimaryLink href={`/inventory/${row.itemId}`}>{row.code}</PrimaryLink>,
        },
        { label: "品名", value: (row) => row.name },
        {
          label: "手持ち",
          sortKey: "onHand",
          align: "right",
          value: (row) => <Quantity value={row.onHand} unit={row.unit} className="font-bold" />,
        },
        { label: "引当", align: "right", value: (row) => formatDecimal(row.allocated) },
        {
          label: "使える在庫",
          sortKey: "available",
          align: "right",
          value: (row) => formatDecimal(row.available),
        },
        { label: "計画の所要", align: "right", value: (row) => formatDecimal(row.planned) },
        {
          // 内訳(発注残、依頼中、製造中)は、品目の詳細と出力したファイルで確認できる
          label: "入庫の予定",
          align: "right",
          value: (row) => formatDecimal(row.onOrder.add(row.requested).add(row.inProduction)),
        },
        { label: "安全在庫", align: "right", value: (row) => formatDecimal(row.safetyStock) },
        {
          label: "発注点",
          align: "right",
          value: (row) => (row.type === "MATERIAL" ? formatDecimal(row.reorderPoint) : "–"),
        },
        showCost && {
          label: "評価単価",
          align: "right",
          value: (row) => (row.unitCost ? formatDecimal(row.unitCost.toDecimalPlaces(2)) : "–"),
        },
        showCost && {
          label: "在庫金額",
          sortKey: "value",
          align: "right",
          value: (row) => (row.value ? formatYen(row.value) : "–"),
        },
        { label: "状況", value: (row) => <StockStatus position={row} /> },
      ]}
    >
      <InventoryNav current="/inventory" />
      {showCost && (
        <p className="mb-3 text-sm text-muted-foreground">
          表示条件に一致する在庫の金額:{" "}
          <span className="font-bold text-foreground tabular-nums">{formatYen(stockValueOf(rows))}</span>
          (移動平均法による評価)
        </p>
      )}
    </DataList>
  );
}
