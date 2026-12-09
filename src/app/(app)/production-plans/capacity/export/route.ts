import { z } from "zod";
import { loadCalendar } from "@/features/calendar/service";
import { getCapacityOutlook } from "@/features/production/capacity";
import { CAPACITY_COLUMNS, DELAY_COLUMNS } from "@/features/production/columns";
import { listDelays } from "@/features/production/delay-queries";
import { businessToday } from "@/lib/format";
import { listParams, searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";
import { exportTable } from "@/server/table-export";

const paramsSchema = z.object({ table: listParams.choice(["capacity", "delays"], "capacity") });

export const GET = authorizedRoute("productionPlans.view", async (context, request) => {
  const { table } = paramsSchema.parse(searchParamsOf(request));
  const today = businessToday();
  const calendar = await loadCalendar(db);
  if (table === "delays") {
    return exportTable(context, request, {
      entityType: "productionOrder",
      title: "遅れている生産",
      columns: DELAY_COLUMNS,
      rows: await listDelays(today, calendar),
    });
  }
  return exportTable(context, request, {
    entityType: "productionOrder",
    title: "工程の能力と負荷",
    columns: CAPACITY_COLUMNS,
    rows: (await getCapacityOutlook(today, calendar)).rows,
  });
});
