import { goodsReceiptColumns } from "@/features/goods-receipts/columns";
import { listGoodsReceiptLinesForExport } from "@/features/goods-receipts/queries";
import { goodsReceiptListSchema } from "@/features/goods-receipts/schema";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("goodsReceipts.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(goodsReceiptListSchema.parse(searchParamsOf(request)), showPrice, "number");
  return exportTable(context, request, {
    entityType: "goodsReceipt",
    title: "入荷明細",
    columns: goodsReceiptColumns(showPrice),
    rows: await listGoodsReceiptLinesForExport(params),
    rowKey: ({ receipt }) => receipt.id,
  });
});
