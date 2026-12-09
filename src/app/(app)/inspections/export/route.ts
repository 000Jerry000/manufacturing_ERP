import { INSPECTION_COLUMNS } from "@/features/inspections/columns";
import { listInspectionsForExport } from "@/features/inspections/queries";
import { inspectionListSchema } from "@/features/inspections/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "inspection",
    title: "品質検査",
    columns: INSPECTION_COLUMNS,
    rows: await listInspectionsForExport(inspectionListSchema.parse(searchParamsOf(request))),
  }),
);
