"use server";

import {
  orderOperationSchema,
  purchaseOrderSchema,
  updatePurchaseOrderSchema,
} from "@/features/purchase-orders/schema";
import * as service from "@/features/purchase-orders/service";
import { reorderSchema } from "@/features/replenishment/schema";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "purchaseOrders.edit";

export const createPurchaseOrderAction = authorizedMutation({
  permission,
  schema: purchaseOrderSchema,
  handler: service.createPurchaseOrder,
});

export const updatePurchaseOrderAction = authorizedMutation({
  permission,
  schema: updatePurchaseOrderSchema,
  handler: (context, { values, ...target }) => service.updatePurchaseOrder(context, target, values),
});

export const orderShortagesAction = authorizedMutation({
  permission,
  schema: reorderSchema,
  handler: (context, { lines }) => service.orderShortages(context, lines),
});

export const orderOperationAction = authorizedMutation({
  permission,
  schema: orderOperationSchema,
  handler: async (context, { operationId }) => {
    const created = await service.orderOperation(context, operationId);
    return { href: `/purchase-orders/${created.id}` };
  },
});

export const removePurchaseOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.removePurchaseOrder,
});

export const requestPurchaseOrderApprovalAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.requestPurchaseOrderApproval,
});

export const placePurchaseOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.placePurchaseOrder,
});

export const withdrawPurchaseOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.withdrawPurchaseOrder,
});

export const approvePurchaseOrderAction = authorizedMutation({
  permission: "purchaseOrders.approve",
  schema: versionedId,
  handler: service.approvePurchaseOrder,
});

export const approvePurchaseOrdersAction = authorizedMutation(
  bulk("purchaseOrders.approve", service.approvePurchaseOrder),
);

export const rejectPurchaseOrderAction = authorizedMutation({
  permission: "purchaseOrders.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectPurchaseOrder(context, target, reason),
});

export const cancelPurchaseOrderAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelPurchaseOrder(context, target, reason),
});

export const closePurchaseOrderAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.closePurchaseOrder(context, target, reason),
});
