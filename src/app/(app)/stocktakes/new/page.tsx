import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { StocktakeForm } from "@/features/stocktakes/stocktake-form";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "棚卸の開始" };

export default async function NewStocktakePage() {
  await requirePermission("stocktakes.edit");
  const warehouses = await listActiveWarehouses();
  return (
    <>
      <PageHeader
        title="棚卸の開始"
        trail={[{ label: "在庫管理" }, { label: "棚卸", href: "/stocktakes" }]}
      />
      <StocktakeForm
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        defaultValues={{ warehouseId: warehouses[0]?.id ?? "", countDate: businessToday(), notes: "" }}
      />
    </>
  );
}
