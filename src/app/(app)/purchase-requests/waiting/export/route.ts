import { canViewMaterialCost } from "@/features/items/access";
import { waitingLineColumns } from "@/features/purchase-requests/columns";
import { listWaitingLines } from "@/features/purchase-requests/queries";
import { waitingLineListSchema } from "@/features/purchase-requests/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseRequests.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "purchaseRequest",
    title: "発注待ちの購買依頼",
    columns: waitingLineColumns(canViewMaterialCost(context.actor.permissions)),
    rows: await listWaitingLines(waitingLineListSchema.parse(searchParamsOf(request))),
  }),
);
