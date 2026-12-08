import { materialStockColumns } from "@/features/inventory/columns";
import { materialStockListSchema } from "@/features/inventory/schema";
import { listMaterialStock } from "@/features/inventory/stock-queries";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inventory.view", async (context, request) => {
  const { permissions } = context.actor;
  return exportTable(context, request, {
    entityType: "stock",
    title: "材料の在庫",
    columns: materialStockColumns(permissions),
    rowKey: (row) => row.position.itemId,
    rows: await listMaterialStock(materialStockListSchema.parse(searchParamsOf(request)), permissions),
  });
});
