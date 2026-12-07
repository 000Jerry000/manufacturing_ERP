import { goodsReceiptColumns } from "@/features/goods-receipts/columns";
import { listGoodsReceiptLinesForExport } from "@/features/goods-receipts/queries";
import { goodsReceiptListSchema } from "@/features/goods-receipts/schema";
import { canViewMaterialCost } from "@/features/items/access";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("goodsReceipts.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "goodsReceipt",
    title: "入荷明細",
    columns: goodsReceiptColumns(canViewMaterialCost(context.actor.permissions)),
    rows: await listGoodsReceiptLinesForExport(goodsReceiptListSchema.parse(searchParamsOf(request))),
  }),
);
