import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { purchaseHistoryColumns } from "@/features/purchase-history/columns";
import { listPurchaseHistoryForExport } from "@/features/purchase-history/queries";
import { purchaseHistoryListSchema } from "@/features/purchase-history/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseOrders.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(purchaseHistoryListSchema.parse(searchParamsOf(request)), showPrice, "date");
  return exportTable(context, request, {
    entityType: "purchaseOrder",
    title: "購買履歴",
    columns: purchaseHistoryColumns(showPrice),
    rows: await listPurchaseHistoryForExport(params),
  });
});
