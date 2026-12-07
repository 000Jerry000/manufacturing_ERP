import { CUSTOMER_COLUMNS } from "@/features/customers/columns";
import { listCustomersForExport } from "@/features/customers/queries";
import { customerListSchema } from "@/features/customers/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("customers.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "customer",
    title: "得意先一覧",
    columns: CUSTOMER_COLUMNS,
    rows: await listCustomersForExport(customerListSchema.parse(searchParamsOf(request))),
  }),
);
