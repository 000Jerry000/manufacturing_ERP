import { loadCalendar } from "@/features/calendar/service";
import { PROCESS_RESULT_COLUMNS } from "@/features/production-progress/columns";
import { processResults } from "@/features/production-progress/queries";
import { overviewSchema } from "@/features/production-progress/schema";
import { periodStart } from "@/features/production-progress/summary";
import { businessToday } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("productionOrders.view", async (context, request) => {
  const { department, period } = overviewSchema.parse(searchParamsOf(request));
  const today = businessToday();
  const calendar = await loadCalendar(db);
  const from = periodStart(today, Number(period), calendar);
  return exportTable(context, request, {
    entityType: "productionOrder",
    title: "工程ごとの予定と実績",
    columns: PROCESS_RESULT_COLUMNS,
    rows: await processResults(from, today, department),
  });
});
