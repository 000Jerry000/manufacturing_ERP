import { PATTERN_COLUMNS } from "@/features/schedules/columns";
import { listWorkPatterns } from "@/features/schedules/queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("attendance.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "workPattern",
    title: "勤務パターン",
    columns: PATTERN_COLUMNS,
    rows: await listWorkPatterns(),
  }),
);
