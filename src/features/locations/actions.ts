"use server";

import { createLocationSchema, setItemLocationSchema, updateLocationSchema } from "@/features/locations/schema";
import { createLocation, locationLifecycle, setItemLocation, updateLocation } from "@/features/locations/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "inventory.edit";

export const createLocationAction = authorizedMutation({
  permission,
  schema: createLocationSchema,
  handler: createLocation,
});

export const updateLocationAction = authorizedMutation({
  permission,
  schema: updateLocationSchema,
  handler: updateLocation,
});

export const setLocationActiveAction = authorizedMutation({
  permission,
  schema: setActiveInput,
  handler: (context, { id, isActive }) => locationLifecycle.setActive(context, id, isActive),
});

export const removeLocationAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: (context, { id }) => locationLifecycle.remove(context, id),
});

export const setItemLocationAction = authorizedMutation({
  permission,
  schema: setItemLocationSchema,
  handler: setItemLocation,
});
