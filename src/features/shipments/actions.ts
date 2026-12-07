"use server";

import { shipmentSchema } from "@/features/shipments/schema";
import { cancelShipment, createShipment } from "@/features/shipments/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createShipmentAction = authorizedMutation({
  permission: "shipments.edit",
  schema: shipmentSchema,
  handler: createShipment,
});

export const cancelShipmentAction = authorizedMutation({
  permission: "shipments.edit",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelShipment(context, target, reason),
});
