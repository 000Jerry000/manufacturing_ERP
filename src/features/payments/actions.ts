"use server";

import { allocatePaymentSchema, paymentSchema } from "@/features/payments/schema";
import { allocatePayment, cancelPayment, createPayment } from "@/features/payments/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "payments.edit";

export const createPaymentAction = authorizedMutation({
  permission,
  schema: paymentSchema,
  handler: createPayment,
});

export const allocatePaymentAction = authorizedMutation({
  permission,
  schema: allocatePaymentSchema,
  handler: allocatePayment,
});

export const cancelPaymentAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelPayment(context, target, reason),
});
