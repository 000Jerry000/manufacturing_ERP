import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { purchaseReturnColumns } from "@/features/purchase-returns/columns";
import { listPurchaseReturnLinesForExport } from "@/features/purchase-returns/queries";
import { purchaseReturnListSchema } from "@/features/purchase-returns/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("goodsReceipts.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(purchaseReturnListSchema.parse(searchParamsOf(request)), showPrice, "number");
  return exportTable(context, request, {
    entityType: "purchaseReturn",
    title: "仕入先への返品",
    columns: purchaseReturnColumns(showPrice),
    rows: await listPurchaseReturnLinesForExport(params),
    rowKey: ({ document }) => document.id,
  });
});
