import { MEASUREMENT_COLUMNS } from "@/features/inspections/columns";
import { listMeasurementsForExport } from "@/features/inspections/queries";
import { measurementListSchema } from "@/features/inspections/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("inspections.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "inspection",
    title: "測定の記録",
    columns: MEASUREMENT_COLUMNS,
    rows: await listMeasurementsForExport(measurementListSchema.parse(searchParamsOf(request))),
  }),
);
