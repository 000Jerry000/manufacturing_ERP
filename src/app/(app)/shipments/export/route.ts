import { canViewSalesPrice } from "@/features/items/access";
import { shipmentColumns } from "@/features/shipments/columns";
import { listShipmentLinesForExport } from "@/features/shipments/queries";
import { shipmentListSchema } from "@/features/shipments/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("shipments.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "shipment",
    title: "出荷明細",
    columns: shipmentColumns(canViewSalesPrice(context.actor.permissions)),
    rows: await listShipmentLinesForExport(shipmentListSchema.parse(searchParamsOf(request))),
    rowKey: ({ shipment }) => shipment.id,
  }),
);
