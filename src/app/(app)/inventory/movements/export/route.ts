import { movementColumns } from "@/features/inventory/columns";
import { listMovementsForExport } from "@/features/inventory/queries";
import { movementListSchema } from "@/features/inventory/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inventory.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "stock",
    title: "入出庫の履歴",
    columns: movementColumns(context.actor.permissions),
    rows: await listMovementsForExport(movementListSchema.parse(searchParamsOf(request))),
  }),
);
