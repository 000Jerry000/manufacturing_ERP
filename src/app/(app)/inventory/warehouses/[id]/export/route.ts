import { z } from "zod";
import { getWarehouse } from "@/features/inventory/queries";
import { LOCATION_ITEM_COLUMNS } from "@/features/locations/columns";
import { listLocationItemsForExport } from "@/features/locations/queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inventory.view", async (context, request, params) => {
  const id = z.uuid().safeParse(params.id);
  const warehouse = id.success ? await getWarehouse(id.data) : null;
  if (!warehouse) return new Response("倉庫が見つかりません", { status: 404 });
  return exportTable(context, request, {
    entityType: "storageLocation",
    title: `${warehouse.name}の棚番一覧`,
    columns: LOCATION_ITEM_COLUMNS,
    rows: await listLocationItemsForExport(warehouse.id),
    rowKey: null,
  });
});
