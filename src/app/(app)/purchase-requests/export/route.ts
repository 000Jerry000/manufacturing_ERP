import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { purchaseRequestColumns } from "@/features/purchase-requests/columns";
import { listPurchaseRequestLinesForExport } from "@/features/purchase-requests/queries";
import { purchaseRequestListSchema } from "@/features/purchase-requests/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseRequests.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(purchaseRequestListSchema.parse(searchParamsOf(request)), showPrice, "number");
  return exportTable(context, request, {
    entityType: "purchaseRequest",
    title: "購買依頼一覧",
    columns: purchaseRequestColumns(showPrice),
    rows: await listPurchaseRequestLinesForExport(params),
    rowKey: ({ request }) => request.id,
  });
});
