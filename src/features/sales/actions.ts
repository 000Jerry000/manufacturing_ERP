"use server";

import {
  acceptShipmentSchema,
  reverseSaleSchema,
  salesChargeSchema,
  salesDiscountSchema,
  salesReturnSchema,
} from "@/features/sales/schema";
import * as service from "@/features/sales/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "sales.edit";

export const acceptShipmentAction = authorizedMutation({
  permission,
  schema: acceptShipmentSchema,
  handler: async (context, input) => {
    const { number } = await service.acceptShipment(context, input);
    return { message: `検収を登録し、売上「${number}」を計上しました` };
  },
});

export const cancelAcceptanceAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelAcceptance(context, target, reason),
});

export const createSalesReturnAction = authorizedMutation({
  permission,
  schema: salesReturnSchema,
  handler: service.createSalesReturn,
});

export const createSalesDiscountAction = authorizedMutation({
  permission,
  schema: salesDiscountSchema,
  handler: service.createSalesDiscount,
});

export const createSalesChargeAction = authorizedMutation({
  permission,
  schema: salesChargeSchema,
  handler: service.createSalesCharge,
});

export const cancelAdjustmentAction = authorizedMutation({
  permission,
  schema: reverseSaleSchema,
  handler: (context, { id, reason }) => service.cancelAdjustment(context, id, reason),
});
