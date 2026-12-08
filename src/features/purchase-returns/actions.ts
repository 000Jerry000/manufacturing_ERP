"use server";

import { purchaseReturnSchema } from "@/features/purchase-returns/schema";
import { cancelPurchaseReturn, createPurchaseReturn } from "@/features/purchase-returns/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

/** 返品は倉庫の仕事なので、入荷と同じ権限で扱う */
const permission = "goodsReceipts.edit";

export const createPurchaseReturnAction = authorizedMutation({
  permission,
  schema: purchaseReturnSchema,
  handler: createPurchaseReturn,
});

export const cancelPurchaseReturnAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelPurchaseReturn(context, target, reason),
});
