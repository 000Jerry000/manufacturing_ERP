import { InvoicePdf } from "@/features/invoices/pdf";
import { getInvoice } from "@/features/invoices/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "invoices.view",
  entityType: "invoice",
  find: getInvoice,
  render: async (invoice) => ({
    title: "請求書",
    document: InvoicePdf({ invoice, company: await getCompanySetting() }),
  }),
});
