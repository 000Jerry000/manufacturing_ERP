"use server";

import { calendarDateSchema, calendarDaySchema } from "@/features/calendar/schema";
import { removeCalendarDay, saveCalendarDays } from "@/features/calendar/service";
import { authorizedMutation } from "@/server/authorized";

export const saveCalendarDaysAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: calendarDaySchema,
  handler: saveCalendarDays,
});

export const removeCalendarDayAction = authorizedMutation({
  permission: "productionPlans.edit",
  schema: calendarDateSchema,
  handler: (context, { date }) => removeCalendarDay(context, date),
});
