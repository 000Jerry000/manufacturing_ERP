import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { WarehouseForm } from "@/features/inventory/warehouse-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "倉庫の登録" };

export default async function NewWarehousePage() {
  await requirePermission("inventory.edit");
  return (
    <>
      <PageHeader
        title="倉庫の登録"
        trail={[{ label: "在庫管理" }, { label: "倉庫", href: "/inventory/warehouses" }]}
      />
      <WarehouseForm defaultValues={{ code: "", name: "", defaultItemType: "NONE" }} />
    </>
  );
}
