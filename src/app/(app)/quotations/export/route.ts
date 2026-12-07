import { QUOTATION_LIST_COLUMNS } from "@/features/quotations/columns";
import { listQuotationsForExport } from "@/features/quotations/queries";
import { quotationListSchema } from "@/features/quotations/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("quotations.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "quotation",
    title: "見積一覧",
    columns: QUOTATION_LIST_COLUMNS,
    rows: await listQuotationsForExport(quotationListSchema.parse(searchParamsOf(request))),
  }),
);
