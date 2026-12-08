import { STANDARD_ITEM_COLUMNS } from "@/features/inspection-standards/columns";
import { listStandardItemsForExport } from "@/features/inspection-standards/queries";
import { standardListSchema } from "@/features/inspection-standards/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "inspectionStandard",
    title: "検査基準",
    columns: STANDARD_ITEM_COLUMNS,
    rows: await listStandardItemsForExport(standardListSchema.parse(searchParamsOf(request))),
    rowKey: ({ standard }) => standard.id,
  }),
);
