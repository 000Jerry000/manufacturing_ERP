"use server";

import { z } from "zod";
import { policiesSchema, preferencesSchema } from "@/features/notifications/schema";
import {
  getNotificationSummary,
  markNotificationsRead,
  saveNotificationPolicies,
  saveNotificationPreferences,
} from "@/features/notifications/service";
import { authorizedAction, authorizedMutation } from "@/server/authorized";

/** ベルの未読の数と、最近の通知。ほかの人の操作で届いた通知を、再読み込みせずに表示する */
export const getNotificationSummaryAction = authorizedAction({
  permission: null,
  schema: z.object({}),
  handler: ({ actor }) => getNotificationSummary(actor.id),
});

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
