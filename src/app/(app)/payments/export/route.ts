import { PAYMENT_COLUMNS } from "@/features/payments/columns";
import { listPaymentsForExport } from "@/features/payments/queries";
import { paymentListSchema } from "@/features/payments/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("payments.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "payment",
    title: "入金一覧",
    columns: PAYMENT_COLUMNS,
    rows: await listPaymentsForExport(paymentListSchema.parse(searchParamsOf(request))),
  }),
);
