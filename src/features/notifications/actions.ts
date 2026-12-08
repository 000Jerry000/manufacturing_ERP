"use server";

import { z } from "zod";
import { policiesSchema, preferencesSchema } from "@/features/notifications/schema";
import {
  markNotificationsRead,
  saveNotificationPolicies,
  saveNotificationPreferences,
} from "@/features/notifications/service";
import { authorizedMutation } from "@/server/authorized";

export const markNotificationsReadAction = authorizedMutation({
  permission: null,
  schema: z.object({ ids: z.array(z.uuid()).max(100).optional() }),
  handler: ({ actor }, { ids }) => markNotificationsRead(actor.id, ids),
});

export const saveNotificationPreferencesAction = authorizedMutation({
  permission: null,
  schema: preferencesSchema,
  handler: saveNotificationPreferences,
});

export const saveNotificationPoliciesAction = authorizedMutation({
  permission: "settings.edit",
  schema: policiesSchema,
  handler: saveNotificationPolicies,
});
