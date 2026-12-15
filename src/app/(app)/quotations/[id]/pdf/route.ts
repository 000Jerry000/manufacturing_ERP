import { QuotationPdf } from "@/features/quotations/pdf";
import { getQuotation } from "@/features/quotations/queries";
import { getCompanySetting, getSystemSetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "quotations.view",
  entityType: "quotation",
  find: getQuotation,
  render: async (quotation, request) => ({
    title: "見積書",
    document: QuotationPdf({
      quotation,
      company: await getCompanySetting(),
      withBreakdown: new URL(request.url).searchParams.get("breakdown") === "1",
      requiresApproval: (await getSystemSetting()).requiresQuotationApproval,
    }),
  }),
});
