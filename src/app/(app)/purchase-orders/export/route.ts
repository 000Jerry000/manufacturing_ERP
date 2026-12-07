import { canViewMaterialCost } from "@/features/items/access";
import { purchaseOrderListColumns } from "@/features/purchase-orders/columns";
import { listPurchaseOrdersForExport } from "@/features/purchase-orders/queries";
import { purchaseOrderListSchema } from "@/features/purchase-orders/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseOrders.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "purchaseOrder",
    title: "発注一覧",
    columns: purchaseOrderListColumns(canViewMaterialCost(context.actor.permissions)),
    rows: await listPurchaseOrdersForExport(purchaseOrderListSchema.parse(searchParamsOf(request))),
  }),
);
