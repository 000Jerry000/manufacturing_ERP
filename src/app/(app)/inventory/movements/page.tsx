import type { Metadata } from "next";
import { DataList } from "@/components/common/data-list";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { movementTableColumns } from "@/features/inventory/movement-cells";
import { listMovements, listWarehouses } from "@/features/inventory/queries";
import { MOVEMENT_TYPE_LABELS, movementListSchema } from "@/features/inventory/schema";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入出庫の履歴" };

export default async function MovementsPage({ searchParams }: PageProps<"/inventory/movements">) {
  const { permissions } = await requirePermission("inventory.view");
  const params = movementListSchema.parse(await searchParams);
  const { total, rows } = await listMovements(params);
  const warehouses = await listWarehouses();

  return (
    <DataList
      title="入出庫の履歴"
      description="在庫の増減の記録です。誤りは、元の記録を残したまま反対の入出庫で取り消します。"
      trail={[{ label: "在庫照会", href: "/inventory" }]}
      path="/inventory/movements"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      empty="条件に一致する入出庫はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "品目コード・品名・ロット番号・内容" },
        { type: "select", name: "type", label: "区分", options: filterOptionsOf(MOVEMENT_TYPE_LABELS) },
        {
          type: "select",
          name: "direction",
          label: "増減",
          options: filterOptionsOf({ IN: "入庫", OUT: "出庫" }),
        },
        {
          type: "select",
          name: "itemType",
          label: "種類",
          options: filterOptionsOf({ MATERIAL: "材料", PRODUCT: "製品・半製品" }),
        },
        { type: "select", name: "warehouse", label: "倉庫", options: recordFilterOptions(warehouses) },
        { type: "date", name: "from", label: "日付(から)" },
        { type: "date", name: "to", label: "日付(まで)" },
      ]}
      columns={movementTableColumns(permissions, { showItem: true, showLot: true })}
    >
      <InventoryNav current="/inventory/movements" />
    </DataList>
  );
}
