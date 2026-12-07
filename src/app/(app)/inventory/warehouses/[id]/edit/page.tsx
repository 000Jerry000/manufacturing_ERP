import type { Metadata } from "next";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { removeWarehouseAction, setWarehouseActiveAction } from "@/features/inventory/actions";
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
        trail={[{ label: "在庫管理" }, { label: "倉庫", href: "/inventory/warehouses" }]}
        actions={
          <MasterActions
            id={warehouse.id}
            name={warehouse.name}
            isActive={warehouse.isActive}
            basePath="/inventory/warehouses"
            hideEdit
            stopLabel="使用停止"
            stopDescription="入出庫の登録で選べなくなります。過去の記録には影響しません。"
            setActive={setWarehouseActiveAction}
            remove={removeWarehouseAction}
          />
        }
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
