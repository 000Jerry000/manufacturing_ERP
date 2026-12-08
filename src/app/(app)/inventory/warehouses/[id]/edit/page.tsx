import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { getWarehouse } from "@/features/inventory/queries";
import { WarehouseForm } from "@/features/inventory/warehouse-form";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "倉庫の編集" };

export default async function EditWarehousePage({ params }: PageProps<"/inventory/warehouses/[id]/edit">) {
  await requirePermission("inventory.edit");
  const warehouse = await findByRouteId(params, getWarehouse);
  return (
    <>
      <PageHeader
        title="倉庫の編集"
        description={`${warehouse.code} ${warehouse.name}`}
        trail={[
          { label: "在庫管理" },
          { label: "倉庫", href: "/inventory/warehouses" },
          { label: warehouse.name, href: `/inventory/warehouses/${warehouse.id}` },
        ]}
      />
      <WarehouseForm
        editing={{ id: warehouse.id, version: warehouse.version }}
        defaultValues={{
          code: warehouse.code,
          name: warehouse.name,
          defaultItemType: warehouse.defaultItemType ?? "NONE",
        }}
      />
    </>
  );
}
