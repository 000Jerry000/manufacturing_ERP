import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { InventoryNav } from "@/features/inventory/inventory-nav";
import { listWarehouses } from "@/features/inventory/queries";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "倉庫" };

export default async function WarehousesPage() {
  const { permissions } = await requirePermission("inventory.view");
  const rows = await listWarehouses();
  const canEdit = permissions.has("inventory.edit");
  return (
    <>
      <PageHeader
        title="倉庫"
        description="在庫を置く倉庫と、その中の棚番を管理します。"
        trail={[{ label: "在庫管理" }, { label: "在庫照会", href: "/inventory" }]}
        actions={
          canEdit && (
            <Button asChild>
              <Link href="/inventory/warehouses/new">
                <Plus />
                倉庫を登録
              </Link>
            </Button>
          )
        }
      />
      <InventoryNav current="/inventory/warehouses" />
      <TableCard
        title={`倉庫(${rows.length}件)`}
        rows={rows}
        rowKey={(row) => row.id}
        empty="倉庫が登録されていません。"
        columns={[
          { label: "コード", value: (row) => row.code },
          {
            label: "倉庫名",
            value: (row) => <PrimaryLink href={`/inventory/warehouses/${row.id}`}>{row.name}</PrimaryLink>,
          },
          {
            label: "初期値にする品目",
            value: (row) =>
              row.defaultItemType ? ITEM_TYPE_LABELS[row.defaultItemType] : "–",
          },
          { label: "棚番", align: "right", value: (row) => `${row._count.locations}件` },
          { label: "在庫のある品目", align: "right", value: (row) => `${row._count.balances}件` },
          {
            label: "状態",
            value: (row) => <ActiveBadge isActive={row.isActive} activeLabel="使用中" inactiveLabel="使用停止" />,
          },
        ]}
      />
    </>
  );
}
