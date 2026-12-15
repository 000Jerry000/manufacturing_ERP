import { canViewMaterialCost } from "@/features/items/access";
import { PurchaseOrderPdf } from "@/features/purchase-orders/pdf";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { PURCHASE_ORDER_DOCUMENTS } from "@/features/purchase-orders/schema";
import { getCompanySetting, loadFlowSetting } from "@/features/settings/service";
import { db } from "@/server/db";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "purchaseOrders.view",
  allow: canViewMaterialCost,
  entityType: "purchaseOrder",
  find: getPurchaseOrder,
  render: async (order) => ({
    title: PURCHASE_ORDER_DOCUMENTS[order.type],
    document: PurchaseOrderPdf({
      order,
      company: await getCompanySetting(),
      requiresApproval: (await loadFlowSetting(db)).requiresPurchaseApproval,
    }),
  }),
});
