import { saleColumns } from "@/features/sales/columns";
import { listSaleLinesForExport } from "@/features/sales/queries";
import { saleListSchema } from "@/features/sales/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("sales.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "sale",
    title: "売上明細",
    columns: saleColumns(context.actor.permissions.has("costs.view")),
    rows: await listSaleLinesForExport(saleListSchema.parse(searchParamsOf(request))),
    rowKey: ({ sale }) => sale.id,
  }),
);
