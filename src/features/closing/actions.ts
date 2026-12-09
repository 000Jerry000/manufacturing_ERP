"use server";

import { closeMonthSchema, reopenMonthSchema } from "@/features/closing/schema";
import { closeMonth, reopenMonth } from "@/features/closing/service";
import { authorizedMutation } from "@/server/authorized";

export const closeMonthAction = authorizedMutation({
  permission: "closing.edit",
  schema: closeMonthSchema,
  handler: closeMonth,
});

export const reopenMonthAction = authorizedMutation({
  permission: "closing.edit",
  schema: reopenMonthSchema,
  handler: reopenMonth,
});
