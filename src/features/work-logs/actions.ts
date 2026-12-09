"use server";

import { z } from "zod";
import { searchOperations } from "@/features/work-logs/queries";
import { finishWorkSchema, startWorkSchema, updateWorkSchema, workLogSchema } from "@/features/work-logs/schema";
import * as service from "@/features/work-logs/service";
import { idInput, plainText, reasonInput } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";

export const startWorkAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: startWorkSchema,
  handler: service.startWork,
});

export const finishWorkAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: finishWorkSchema,
  handler: service.finishWork,
});

export const recordWorkAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: workLogSchema,
  handler: service.recordWork,
});

export const updateWorkAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: updateWorkSchema,
  handler: (context, { values, ...target }) => service.updateWork(context, target, values),
});

export const cancelWorkAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelWork(context, target, reason),
});

export const completeOperationAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: idInput,
  handler: service.completeOperation,
});

export const reopenOperationAction = authorizedMutation({
  permission: "workLogs.edit",
  schema: idInput,
  handler: service.reopenOperation,
});

export const lookupOperationsAction = authorizedAction({
  permission: "workLogs.edit",
  schema: z.object({ query: plainText.max(50) }),
  handler: (_context, { query }) => searchOperations(query),
});
