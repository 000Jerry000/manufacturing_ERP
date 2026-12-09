import { inventoryColumns } from "@/features/inventory/columns";
import { listInventory } from "@/features/inventory/queries";
import { inventoryListSchema } from "@/features/inventory/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inventory.view", async (context, request) => {
  const { permissions } = context.actor;
  return exportTable(context, request, {
    entityType: "stock",
    title: "在庫一覧",
    columns: inventoryColumns(permissions),
    rows: await listInventory(inventoryListSchema.parse(searchParamsOf(request)), permissions),
  });
});
