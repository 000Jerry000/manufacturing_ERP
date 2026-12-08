import { ClipboardCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { removeWarehouseAction, setWarehouseActiveAction } from "@/features/inventory/actions";
import { getWarehouse } from "@/features/inventory/queries";
import { DEFAULT_ITEM_TYPE_LABELS } from "@/features/inventory/schema";
import { LocationTable } from "@/features/locations/location-table";
import { listLocations } from "@/features/locations/queries";
import { formatCount } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "倉庫の詳細" };

export default async function WarehouseDetailPage({ params }: PageProps<"/inventory/warehouses/[id]">) {
  const { permissions } = await requirePermission("inventory.view");
  const warehouse = await findByRouteId(params, getWarehouse);
  const canEdit = permissions.has("inventory.edit");
  const stocked = { warehouseId: warehouse.id, quantity: { gt: 0 } };
  const [locations, materials, lots] = await Promise.all([
    listLocations(warehouse.id),
    db.stockBalance.count({ where: { ...stocked, item: { type: "MATERIAL" } } }),
    db.lotBalance.count({ where: stocked }),
  ]);

  return (
    <>
      <PageHeader
        title={warehouse.name}
        description={warehouse.code}
        badge={<ActiveBadge isActive={warehouse.isActive} activeLabel="使用中" inactiveLabel="使用停止" />}
        trail={[
          { label: "在庫管理" },
          { label: "在庫照会", href: "/inventory" },
          { label: "倉庫", href: "/inventory/warehouses" },
        ]}
        actions={
          <>
            <ExportButtons path={`/inventory/warehouses/${warehouse.id}/export`} />
            {canEdit && (
              <MasterActions
                id={warehouse.id}
                name={warehouse.name}
                isActive={warehouse.isActive}
                basePath="/inventory/warehouses"
                stopLabel="使用停止"
                stopDescription="入出庫の登録で選べなくなります。過去の記録には影響しません。"
                setActive={setWarehouseActiveAction}
                remove={removeWarehouseAction}
              />
            )}
          </>
        }
      />
      <DetailCard
        title="倉庫の内容"
        aside={
          permissions.has("stocktakes.edit") &&
          warehouse.isActive && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/stocktakes/new">
                <ClipboardCheck />
                棚卸を始める
              </Link>
            </Button>
          )
        }
        items={[
          ["初期値にする品目", DEFAULT_ITEM_TYPE_LABELS[warehouse.defaultItemType ?? "NONE"]],
          [
            "材料の在庫",
            <RelatedLink key="materials" href={`/inventory/materials?warehouse=${warehouse.id}`} allowed>
              {formatCount(materials)}品目
            </RelatedLink>,
          ],
          [
            "製品の在庫",
            <RelatedLink key="products" href={`/inventory/products?warehouse=${warehouse.id}`} allowed>
              {formatCount(lots)}ロット
            </RelatedLink>,
          ],
          [
            "入出庫",
            <RelatedLink key="movements" href={`/inventory/movements?warehouse=${warehouse.id}`} allowed>
              この倉庫の履歴
            </RelatedLink>,
          ],
        ]}
      />
      <LocationTable warehouseId={warehouse.id} rows={locations} canEdit={canEdit} />
    </>
  );
}
