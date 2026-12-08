import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { categoryFilterOptions, listProductCategories } from "@/features/categories/queries";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { listWarehouses } from "@/features/inventory/queries";
import { productStockListSchema } from "@/features/inventory/schema";
import { listProductStock } from "@/features/inventory/stock-queries";
import { canViewStockCost } from "@/features/items/access";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDate, formatDecimal, formatYen } from "@/lib/format";
import { sum } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の在庫" };

export default async function ProductStockPage({ searchParams }: PageProps<"/inventory/products">) {
  const { permissions } = await requirePermission("inventory.view");
  const params = productStockListSchema.parse(await searchParams);
  const [rows, categories, warehouses] = await Promise.all([
    listProductStock(params, permissions),
    listProductCategories(),
    listWarehouses(),
  ]);
  const showCost = canViewStockCost(permissions, "PRODUCT");
  const start = (params.page - 1) * params.size;

  return (
    <DataList
      title="製品の在庫"
      description="製品と半製品の在庫を、製造したロットごとに確認します。"
      trail={[{ label: "在庫管理" }, { label: "在庫照会", href: "/inventory" }]}
      path="/inventory/products"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => `${row.lot.id}:${row.warehouse.id}`}
      empty="条件に一致する製品の在庫はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製品コード・製品名・ロット・指示・受注番号" },
        { type: "select", name: "category", label: "区分", options: categoryFilterOptions(categories) },
        { type: "select", name: "warehouse", label: "倉庫", options: recordFilterOptions(warehouses) },
        {
          type: "select",
          name: "reserved",
          label: "引当",
          options: filterOptionsOf({ FREE: "使える在庫あり", RESERVED: "引当あり" }),
        },
        { type: "date", name: "from", label: "製造日(から)" },
        { type: "date", name: "to", label: "製造日(まで)" },
      ]}
      columns={[
        {
          label: "製品",
          sortKey: "code",
          value: ({ item }) => (
            <>
              <PrimaryLink href={`/inventory/${item.id}`}>{item.code}</PrimaryLink>
              <span className="ml-2">{item.name}</span>
            </>
          ),
        },
        {
          label: "ロット番号",
          sortKey: "lot",
          value: ({ lot }) => <PrimaryLink href={`/inventory/lots/${lot.id}`}>{lot.number}</PrimaryLink>,
        },
        { label: "製造日", sortKey: "producedOn", value: ({ lot }) => formatDate(lot.producedOn) },
        { label: "倉庫", value: (row) => row.warehouse.name },
        { label: "棚番", value: (row) => row.location || "–" },
        {
          label: "手持ち",
          sortKey: "quantity",
          align: "right",
          value: (row) => <Quantity value={row.quantity} unit={row.item.unit} className="font-bold" />,
        },
        { label: "引当", align: "right", value: (row) => formatDecimal(row.reserved) },
        {
          label: "使える在庫",
          align: "right",
          value: (row) => <Quantity value={row.available} unit={row.item.unit} />,
        },
        {
          label: "受注",
          value: ({ lot }) => {
            const order = lot.productionOrder?.salesOrderLine?.salesOrder;
            return order ? (
              <RelatedLink href={`/sales-orders/${order.id}`} allowed={permissions.has("salesOrders.view")}>
                {order.number}
              </RelatedLink>
            ) : (
              "–"
            );
          },
        },
        showCost && {
          label: "評価単価",
          align: "right",
          value: (row) => formatDecimal(row.unitCost!.toDecimalPlaces(2)),
        },
        showCost && {
          label: "在庫金額",
          sortKey: "value",
          align: "right",
          value: (row) => formatYen(row.value!),
        },
      ]}
    >
      <InventoryNav current="/inventory/products" />
      {showCost && (
        <p className="mb-3 text-sm text-muted-foreground">
          表示条件に一致する製品の金額:{" "}
          <span className="font-bold text-foreground tabular-nums">
            {formatYen(sum(rows.map((row) => row.value!)))}
          </span>
          (移動平均法による評価)
        </p>
      )}
    </DataList>
  );
}
