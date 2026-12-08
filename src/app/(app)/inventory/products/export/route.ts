import { productStockColumns } from "@/features/inventory/columns";
import { productStockListSchema } from "@/features/inventory/schema";
import { listProductStock } from "@/features/inventory/stock-queries";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inventory.view", async (context, request) => {
  const { permissions } = context.actor;
  return exportTable(context, request, {
    entityType: "stock",
    title: "製品の在庫",
    columns: productStockColumns(permissions),
    rowKey: (row) => `${row.lot.id}:${row.warehouse.id}`,
    rows: await listProductStock(productStockListSchema.parse(searchParamsOf(request)), permissions),
  });
});
