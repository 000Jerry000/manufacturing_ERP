"use server";

import {
  fromStockSchema,
  productionPlanSchema,
  updateProductionPlanSchema,
} from "@/features/production/schema";
import * as service from "@/features/production/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";

export const createProductionOrderAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: productionPlanSchema,
  handler: service.createProductionOrder,
});

export const previewProductionPlanAction = authorizedAction({
  permission: "productionPlans.edit",
  schema: productionPlanSchema,
  handler: (_context, input) => service.previewProductionPlan(input),
});

export const updateProductionOrderAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: updateProductionPlanSchema,
  handler: (context, { values, ...target }) => service.updateProductionOrder(context, target, values),
});

export const releaseProductionOrderAction = authorizedMutation({
  permission: "productionOrders.approve",
  schema: versionedId,
  handler: service.releaseProductionOrder,
});

export const unreleaseProductionOrderAction = authorizedMutation({
  permission: "productionOrders.approve",
  schema: versionedId,
  handler: service.unreleaseProductionOrder,
});

export const cancelProductionOrderAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelProductionOrder(context, target, reason),
});

export const setLineFromStockAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: fromStockSchema,
  handler: (context, { id, fromStock }) => service.setLineFromStock(context, id, fromStock),
});
