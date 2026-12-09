import { canViewSalesPrice } from "@/features/items/access";
import { salesOrderListColumns } from "@/features/sales-orders/columns";
import { listSalesOrdersForExport } from "@/features/sales-orders/queries";
import { salesOrderListSchema } from "@/features/sales-orders/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("salesOrders.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "salesOrder",
    title: "受注一覧",
    columns: salesOrderListColumns(canViewSalesPrice(context.actor.permissions)),
    rows: await listSalesOrdersForExport(salesOrderListSchema.parse(searchParamsOf(request))),
  }),
);
