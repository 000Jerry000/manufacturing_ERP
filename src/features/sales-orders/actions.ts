"use server";

import { salesOrderSchema, updateSalesOrderSchema } from "@/features/sales-orders/schema";
import * as service from "@/features/sales-orders/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "salesOrders.edit";

export const createSalesOrderAction = authorizedMutation({
  permission,
  schema: salesOrderSchema,
  handler: service.createSalesOrder,
});

export const updateSalesOrderAction = authorizedMutation({
  permission,
  schema: updateSalesOrderSchema,
  handler: (context, { values, ...target }) => service.updateSalesOrder(context, target, values),
});

export const removeSalesOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.removeSalesOrder,
});

export const confirmSalesOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: async (context, target) => {
    const { status } = await service.confirmSalesOrder(context, target);
    return {
      message:
        status === "CONFIRMED"
          ? "受注を確定しました"
          : "与信限度額を超えるため、承認を依頼しました",
    };
  },
});

export const withdrawSalesOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.withdrawSalesOrder,
});

export const approveSalesOrderAction = authorizedMutation({
  permission: "salesOrders.approve",
  schema: versionedId,
  handler: service.approveSalesOrder,
});

export const approveSalesOrdersAction = authorizedMutation(bulk("salesOrders.approve", service.approveSalesOrder));

export const rejectSalesOrderAction = authorizedMutation({
  permission: "salesOrders.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectSalesOrder(context, target, reason),
});

export const reopenSalesOrderAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.reopenSalesOrder,
});

export const cancelSalesOrderAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelSalesOrder(context, target, reason),
});

export const closeSalesOrderAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.closeSalesOrder(context, target, reason),
});
