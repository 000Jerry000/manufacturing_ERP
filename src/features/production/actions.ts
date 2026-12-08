"use server";

import { z } from "zod";
import { materialMovementSchema } from "@/features/production/material-schema";
import { moveMaterials } from "@/features/production/materials";
import {
  fromStockSchema,
  productionPlanSchema,
  updateAssignmentSchema,
  updateProductionPlanSchema,
} from "@/features/production/schema";
import * as service from "@/features/production/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

export const createProductionOrderAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: productionPlanSchema,
  handler: service.createProductionOrder,
});

export const previewProductionPlanAction = authorizedAction({
  permission: "productionPlans.edit",
  schema: z.object({ values: productionPlanSchema, editingId: z.uuid().optional() }),
  handler: (context, { values, editingId }) => service.previewProductionPlan(context, values, editingId),
});

export const updateProductionOrderAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: updateProductionPlanSchema,
  handler: (context, { values, ...target }) => service.updateProductionOrder(context, target, values),
});

export const assignProductionOrderAction = authorizedMutation({
  permission: "productionOrders.edit",
  schema: updateAssignmentSchema,
  handler: (context, { values, ...target }) => service.assignProductionOrder(context, target, values),
});

export const releaseProductionOrderAction = authorizedMutation({
  permission: "productionOrders.approve",
  schema: versionedId,
  handler: service.releaseProductionOrder,
});

export const releaseProductionOrdersAction = authorizedMutation(
  bulk("productionOrders.approve", service.releaseProductionOrder),
);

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

export const abortProductionOrderAction = authorizedMutation({
  permission: "productionOrders.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.abortProductionOrder(context, target, reason),
});

/** 部材は、現場の作業者と倉庫のどちらも出し入れできる */
export const moveMaterialsAction = authorizedMutation({
  permission: ["workLogs.edit", "inventory.edit"],
  schema: materialMovementSchema,
  handler: moveMaterials,
});

export const setLineFromStockAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: fromStockSchema,
  handler: (context, { id, fromStock }) => service.setLineFromStock(context, id, fromStock),
});
