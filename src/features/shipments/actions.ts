"use server";

import { orderSaleSchema, shipmentSchema } from "@/features/shipments/schema";
import { cancelShipment, createShipment, recordOrderSale } from "@/features/shipments/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createShipmentAction = authorizedMutation({
  permission: "shipments.edit",
  schema: shipmentSchema,
  handler: createShipment,
});

/** 在庫と連動しない受注の、売上の計上。売上は出荷に結び付くため、出荷と同じ権限で行う */
export const recordOrderSaleAction = authorizedMutation({
  permission: "shipments.edit",
  schema: orderSaleSchema,
  handler: recordOrderSale,
});

export const cancelShipmentAction = authorizedMutation({
  permission: "shipments.edit",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelShipment(context, target, reason),
});
