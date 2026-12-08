"use server";

import { createPatternSchema, setShiftsSchema, updatePatternSchema } from "@/features/schedules/schema";
import { createPattern, patternLifecycle, setShifts, updatePattern } from "@/features/schedules/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "attendance.edit";

export const createPatternAction = authorizedMutation({
  permission,
  schema: createPatternSchema,
  handler: createPattern,
});

export const updatePatternAction = authorizedMutation({
  permission,
  schema: updatePatternSchema,
  handler: updatePattern,
});

export const setPatternActiveAction = authorizedMutation({
  permission,
  schema: setActiveInput,
  handler: (context, { id, isActive }) => patternLifecycle.setActive(context, id, isActive),
});

export const removePatternAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: (context, { id }) => patternLifecycle.remove(context, id),
});

export const setShiftsAction = authorizedMutation({
  permission,
  schema: setShiftsSchema,
  handler: setShifts,
});
