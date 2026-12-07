import { loadCalendar } from "@/features/calendar/service";
import { PROGRESS_COLUMNS } from "@/features/production-progress/columns";
import { listProgressForExport } from "@/features/production-progress/queries";
import { progressListSchema } from "@/features/production-progress/schema";
import { businessToday } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("productionOrders.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "productionOrder",
    title: "製造指示ごとの進み具合",
    columns: PROGRESS_COLUMNS,
    rows: await listProgressForExport(
      progressListSchema.parse(searchParamsOf(request)),
      businessToday(),
      await loadCalendar(db),
    ),
  }),
);
