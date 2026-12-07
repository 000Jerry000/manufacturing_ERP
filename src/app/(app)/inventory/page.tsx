import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { listInventory, stockValueOf } from "@/features/inventory/queries";
import { inventoryListSchema } from "@/features/inventory/schema";
import { canViewStockCost } from "@/features/items/access";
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
          options: [
            { value: "ALL", label: "すべて" },
            { value: "STOCKED", label: "在庫あり" },
            { value: "SHORT", label: "不足" },
          ],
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
          value: (row) => <Quantity value={row.available} unit={row.unit} />,
        },
        { label: "計画中の所要", align: "right", value: (row) => formatDecimal(row.planned) },
        {
          label: "発注残・製造中",
          align: "right",
          value: (row) => formatDecimal(row.onOrder.add(row.inProduction)),
        },
        { label: "安全在庫", align: "right", value: (row) => formatDecimal(row.safetyStock) },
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
        {
          label: "状況",
          value: (row) =>
            row.shortage.gt(0) ? (
              <StatusBadge tone="danger">{`不足 ${formatDecimal(row.shortage)}${row.unit}`}</StatusBadge>
            ) : (
              <StatusBadge tone="success">充足</StatusBadge>
            ),
        },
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
