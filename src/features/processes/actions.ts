"use server";

import { createProcessSchema, updateProcessSchema } from "@/features/processes/schema";
import { createProcess, processLifecycle, updateProcess } from "@/features/processes/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "processes.edit";

export const createProcessAction = authorizedMutation({
  permission,
  schema: createProcessSchema,
  handler: createProcess,
});

export const updateProcessAction = authorizedMutation({
  permission,
  schema: updateProcessSchema,
  handler: (context, { id, version, values }) => updateProcess(context, id, version, values),
});

export const setProcessActiveAction = authorizedMutation({
  permission,
  schema: setActiveInput,
  handler: (context, { id, isActive }) => processLifecycle.setActive(context, id, isActive),
});

export const removeProcessAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: (context, { id }) => processLifecycle.remove(context, id),
});
