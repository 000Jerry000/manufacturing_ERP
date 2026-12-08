"use server";

import {
  orderRequestLinesSchema,
  purchaseRequestSchema,
  updatePurchaseRequestSchema,
} from "@/features/purchase-requests/schema";
import * as service from "@/features/purchase-requests/service";
import { orderRequestLines } from "@/features/purchase-orders/service";
import { reorderSchema } from "@/features/replenishment/schema";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "purchaseRequests.edit";

export const createPurchaseRequestAction = authorizedMutation({
  permission,
  schema: purchaseRequestSchema,
  handler: service.createPurchaseRequest,
});

export const updatePurchaseRequestAction = authorizedMutation({
  permission,
  schema: updatePurchaseRequestSchema,
  handler: (context, { values, ...target }) => service.updatePurchaseRequest(context, target, values),
});

export const requestReorderAction = authorizedMutation({
  permission,
  schema: reorderSchema,
  handler: (context, { lines }) => service.requestReorder(context, lines),
});

/** 足りない材料があるかどうかと数は、サーバーで計算する */
export const requestShortagesAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: async (context, target) => {
    const { id, number } = await service.requestShortages(context, target);
    return {
      href: `/purchase-requests/${id}`,
      message: `購買依頼を作成しました(${number})。内容を確認して承認を申請してください。`,
    };
  },
});

export const removePurchaseRequestAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.removePurchaseRequest,
});

export const requestPurchaseRequestApprovalAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.requestPurchaseRequestApproval,
});

export const withdrawPurchaseRequestAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.withdrawPurchaseRequest,
});

export const approvePurchaseRequestAction = authorizedMutation({
  permission: "purchaseRequests.approve",
  schema: versionedId,
  handler: service.approvePurchaseRequest,
});

export const approvePurchaseRequestsAction = authorizedMutation(
  bulk("purchaseRequests.approve", service.approvePurchaseRequest),
);

export const rejectPurchaseRequestAction = authorizedMutation({
  permission: "purchaseRequests.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectPurchaseRequest(context, target, reason),
});

export const cancelPurchaseRequestAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelPurchaseRequest(context, target, reason),
});

export const closePurchaseRequestAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.closePurchaseRequest(context, target, reason),
});

/** 承認された依頼の明細を発注にするのは、発注を登録できる人 */
export const orderRequestLinesAction = authorizedMutation({
  permission: "purchaseOrders.edit",
  schema: orderRequestLinesSchema,
  handler: (context, { lines }) => orderRequestLines(context, lines),
});
