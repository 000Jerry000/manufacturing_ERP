import { canViewMaterialCost } from "@/features/items/access";
import { PurchaseOrderPdf } from "@/features/purchase-orders/pdf";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "purchaseOrders.view",
  allow: canViewMaterialCost,
  entityType: "purchaseOrder",
  find: getPurchaseOrder,
  render: async (order) => ({
    title: "注文書",
    document: PurchaseOrderPdf({ order, company: await getCompanySetting() }),
  }),
});
