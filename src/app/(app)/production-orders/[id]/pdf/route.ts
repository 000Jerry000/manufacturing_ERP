import { ProductionOrderPdf } from "@/features/production/pdf";
import { getProductionOrder } from "@/features/production/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "productionOrders.view",
  entityType: "productionOrder",
  find: getProductionOrder,
  render: async (order) => ({
    title: "製造指示書",
    document: ProductionOrderPdf({ order, companyName: (await getCompanySetting()).name }),
  }),
});
