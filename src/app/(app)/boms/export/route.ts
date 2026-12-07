import { BOM_LIST_COLUMNS } from "@/features/boms/columns";
import { listBomsForExport } from "@/features/boms/queries";
import { bomListSchema } from "@/features/boms/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("products.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "product",
    title: "部品構成一覧",
    columns: BOM_LIST_COLUMNS,
    rows: await listBomsForExport(bomListSchema.parse(searchParamsOf(request))),
  }),
);
