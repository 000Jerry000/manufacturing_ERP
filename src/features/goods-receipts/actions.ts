"use server";

import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { cancelGoodsReceipt, createGoodsReceipt } from "@/features/goods-receipts/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createGoodsReceiptAction = authorizedMutation({
  permission: "goodsReceipts.edit",
  schema: goodsReceiptSchema,
  handler: createGoodsReceipt,
});

export const cancelGoodsReceiptAction = authorizedMutation({
  permission: "goodsReceipts.edit",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelGoodsReceipt(context, target, reason),
});
