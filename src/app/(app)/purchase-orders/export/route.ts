import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { purchaseOrderListColumns } from "@/features/purchase-orders/columns";
import { listPurchaseOrdersForExport } from "@/features/purchase-orders/queries";
import { purchaseOrderListSchema } from "@/features/purchase-orders/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseOrders.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(purchaseOrderListSchema.parse(searchParamsOf(request)), showPrice, "number");
  return exportTable(context, request, {
    entityType: "purchaseOrder",
    title: "発注一覧",
    columns: purchaseOrderListColumns(showPrice),
    rows: await listPurchaseOrdersForExport(params),
  });
});
