"use server";

import { priorSaleSchema, updatePriorSaleSchema } from "@/features/prior-sales/schema";
import * as service from "@/features/prior-sales/service";
import { versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createPriorSaleAction = authorizedMutation({
  permission: "sales.edit",
  schema: priorSaleSchema,
  handler: service.createPriorSale,
});

export const updatePriorSaleAction = authorizedMutation({
  permission: "sales.edit",
  schema: updatePriorSaleSchema,
  handler: service.updatePriorSale,
});

export const removePriorSaleAction = authorizedMutation({
  permission: "sales.edit",
  schema: versionedId,
  handler: service.removePriorSale,
});
