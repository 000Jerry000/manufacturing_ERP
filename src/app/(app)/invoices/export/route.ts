import { INVOICE_COLUMNS } from "@/features/invoices/columns";
import { listInvoicesForExport } from "@/features/invoices/queries";
import { invoiceListSchema } from "@/features/invoices/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("invoices.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "invoice",
    title: "請求一覧",
    columns: INVOICE_COLUMNS,
    rows: await listInvoicesForExport(invoiceListSchema.parse(searchParamsOf(request))),
  }),
);
