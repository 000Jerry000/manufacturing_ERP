import { BOARD_COLUMNS } from "@/features/process-board/columns";
import { boardSchema, getProcessBoard } from "@/features/process-board/queries";
import { getOwnEmployee } from "@/features/work-logs/queries";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("processes.view", async (context, request) => {
  const own = await getOwnEmployee(context.actor.id);
  return exportTable(context, request, {
    entityType: "productionOrder",
    title: "工程の進み具合",
    columns: BOARD_COLUMNS,
    rows: (await getProcessBoard(boardSchema.parse(searchParamsOf(request)), own?.id)).rows,
    rowKey: null,
  });
});
