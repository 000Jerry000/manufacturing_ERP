import { RECEIVABLE_COLUMNS } from "@/features/invoices/columns";
import { listReceivables } from "@/features/invoices/queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("invoices.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "invoice",
    title: "売掛金残高",
    columns: RECEIVABLE_COLUMNS,
    rows: await listReceivables(),
    rowKey: null,
  }),
);
