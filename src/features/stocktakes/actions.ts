"use server";

import { addStocktakeItemSchema, stocktakeCountSchema, stocktakeSchema } from "@/features/stocktakes/schema";
import * as service from "@/features/stocktakes/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const edit = "stocktakes.edit";
const approve = "stocktakes.approve";

export const createStocktakeAction = authorizedMutation({
  permission: edit,
  schema: stocktakeSchema,
  handler: service.createStocktake,
});

export const saveStocktakeCountsAction = authorizedMutation({
  permission: edit,
  schema: stocktakeCountSchema,
  handler: service.saveStocktakeCounts,
});

export const addStocktakeItemAction = authorizedMutation({
  permission: edit,
  schema: addStocktakeItemSchema,
  handler: service.addStocktakeItem,
});

export const requestStocktakeApprovalAction = authorizedMutation({
  permission: edit,
  schema: versionedId,
  handler: service.requestStocktakeApproval,
});

export const withdrawStocktakeAction = authorizedMutation({
  permission: edit,
  schema: versionedId,
  handler: service.withdrawStocktake,
});

export const rejectStocktakeAction = authorizedMutation({
  permission: approve,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectStocktake(context, target, reason),
});

export const approveStocktakeAction = authorizedMutation({
  permission: approve,
  schema: versionedId,
  handler: service.approveStocktake,
});

export const cancelStocktakeAction = authorizedMutation({
  permission: edit,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelStocktake(context, target, reason),
});
