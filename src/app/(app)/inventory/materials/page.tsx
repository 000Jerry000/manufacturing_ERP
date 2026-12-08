import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { categoryFilterOptions, listMaterialCategories } from "@/features/categories/queries";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { listWarehouses } from "@/features/inventory/queries";
import { STOCK_STATUS_LABELS, materialStockListSchema } from "@/features/inventory/schema";
import { listMaterialStock } from "@/features/inventory/stock-queries";
import { StockStatus } from "@/features/inventory/stock-status";
import { canViewStockCost } from "@/features/items/access";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDecimal, formatYen } from "@/lib/format";
import { sum } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料の在庫" };

export default async function MaterialStockPage({ searchParams }: PageProps<"/inventory/materials">) {
  const { permissions } = await requirePermission("inventory.view");
  const params = materialStockListSchema.parse(await searchParams);
  const [rows, categories, warehouses] = await Promise.all([
    listMaterialStock(params, permissions),
    listMaterialCategories(),
    listWarehouses(),
  ]);
  const showCost = canViewStockCost(permissions, "MATERIAL");
  const start = (params.page - 1) * params.size;

  return (
    <DataList
      title="材料の在庫"
      description="材料ごとに、置き場と、引当や発注点を反映した在庫の状況を確認します。"
      trail={[{ label: "在庫管理" }, { label: "在庫照会", href: "/inventory" }]}
      path="/inventory/materials"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => row.position.itemId}
      empty="条件に一致する材料はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "材料コード・材料名・材質・棚番" },
        { type: "select", name: "category", label: "区分", options: categoryFilterOptions(categories) },
        { type: "select", name: "warehouse", label: "倉庫", options: recordFilterOptions(warehouses) },
        { type: "select", name: "status", label: "在庫の状況", options: filterOptionsOf(STOCK_STATUS_LABELS) },
      ]}
      columns={[
        {
          label: "材料",
          sortKey: "code",
          value: ({ position, category, specification }) => (
            <>
              <PrimaryLink href={`/inventory/${position.itemId}`}>{position.code}</PrimaryLink>
              <span className="ml-2">{position.name}</span>
              <p className="text-xs text-muted-foreground">
                {category.name} / {specification}
              </p>
            </>
          ),
        },
        {
          label: "倉庫・棚番",
          value: ({ places, position }) =>
            places.length === 0
              ? "–"
              : places.map((place) => (
                  <p key={place.warehouseId}>
                    {place.warehouse}
                    <span className="ml-2 tabular-nums">{place.location}</span>
                    {places.length > 1 && (
                      <span className="ml-2 text-xs">
                        <Quantity value={place.quantity} unit={position.unit} />
                      </span>
                    )}
                  </p>
                )),
        },
        {
          label: "手持ち",
          sortKey: "onHand",
          align: "right",
          value: ({ position }) => <Quantity value={position.onHand} unit={position.unit} className="font-bold" />,
        },
        { label: "引当", align: "right", value: ({ position }) => formatDecimal(position.allocated) },
        {
          label: "使える在庫",
          sortKey: "available",
          align: "right",
          value: ({ position }) => <Quantity value={position.available} unit={position.unit} />,
        },
        { label: "安全在庫", align: "right", value: ({ position }) => formatDecimal(position.safetyStock) },
        { label: "発注点", align: "right", value: ({ position }) => formatDecimal(position.reorderPoint) },
        showCost && {
          label: "平均仕入単価",
          sortKey: "unitCost",
          align: "right",
          value: (row) => formatDecimal(row.unitCost!.toDecimalPlaces(2)),
        },
        showCost && {
          label: "在庫金額",
          sortKey: "value",
          align: "right",
          value: (row) => formatYen(row.value!),
        },
        { label: "状況", value: ({ position }) => <StockStatus position={position} /> },
      ]}
    >
      <InventoryNav current="/inventory/materials" />
      {showCost && (
        <p className="mb-3 text-sm text-muted-foreground">
          表示条件に一致する材料の金額:{" "}
          <span className="font-bold text-foreground tabular-nums">
            {formatYen(sum(rows.map((row) => row.value!)))}
          </span>
          (移動平均法による評価)
        </p>
      )}
    </DataList>
  );
}
