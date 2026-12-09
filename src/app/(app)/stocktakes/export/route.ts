import { stocktakeColumns } from "@/features/stocktakes/columns";
import { listStocktakeLinesForExport } from "@/features/stocktakes/queries";
import { stocktakeListSchema } from "@/features/stocktakes/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("stocktakes.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "stocktake",
    title: "棚卸明細",
    columns: stocktakeColumns(context.actor.permissions),
    rows: await listStocktakeLinesForExport(stocktakeListSchema.parse(searchParamsOf(request))),
    rowKey: ({ stocktake }) => stocktake.id,
  }),
);
