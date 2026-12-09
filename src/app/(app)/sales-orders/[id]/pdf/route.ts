import { canViewSalesPrice } from "@/features/items/access";
import { SalesOrderPdf } from "@/features/sales-orders/pdf";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "salesOrders.view",
  allow: canViewSalesPrice,
  entityType: "salesOrder",
  find: getSalesOrder,
  render: async (order) => ({
    title: "注文請書",
    document: SalesOrderPdf({ order, company: await getCompanySetting() }),
  }),
});
