import { canViewSalesPrice } from "@/features/items/access";
import { getCompanySetting } from "@/features/settings/service";
import { ShipmentPdf } from "@/features/shipments/pdf";
import { getShipment } from "@/features/shipments/queries";
import { documentPdfRoute } from "@/server/pdf/route";

/** ?amount=1 を付けると、単価と金額の入った納品書にする */
const withAmount = (request: Request) => new URL(request.url).searchParams.get("amount") === "1";

export const GET = documentPdfRoute({
  permission: "shipments.view",
  allow: (permissions, request) => !withAmount(request) || canViewSalesPrice(permissions),
  entityType: "shipment",
  find: getShipment,
  render: async (shipment, request) => ({
    title: "納品書",
    document: ShipmentPdf({ shipment, company: await getCompanySetting(), withAmount: withAmount(request) }),
  }),
});
