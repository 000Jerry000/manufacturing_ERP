import { PAYABLE_PERMISSIONS } from "@/features/payables/access";
import { PAYABLE_COLUMNS, payableTotal } from "@/features/payables/columns";
import { addPayables, listPayables, payableSchema } from "@/features/payables/queries";
import { searchParamsOf } from "@/lib/list-params";
import { monthLabel } from "@/lib/work-calendar";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute(PAYABLE_PERMISSIONS, async (context, request) => {
  const { month } = payableSchema.parse(searchParamsOf(request));
  const rows = await listPayables(month);
  return exportTable(context, request, {
    entityType: "goodsReceipt",
    title: "支払予定",
    columns: PAYABLE_COLUMNS,
    rows,
    total: payableTotal(addPayables(rows)),
    conditions: [`支払う月: ${monthLabel(month)}`],
    rowKey: null,
  });
});
