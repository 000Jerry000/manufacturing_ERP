import { EXPECTED_LINE_COLUMNS } from "@/features/goods-receipts/columns";
import { listExpectedLinesForExport } from "@/features/goods-receipts/queries";
import { expectedReceiptListSchema } from "@/features/goods-receipts/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("goodsReceipts.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "goodsReceipt",
    title: "入荷予定",
    columns: EXPECTED_LINE_COLUMNS,
    rows: await listExpectedLinesForExport(expectedReceiptListSchema.parse(searchParamsOf(request))),
  }),
);
