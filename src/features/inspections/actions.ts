"use server";

import { inspectionSchema, updateInspectionSchema } from "@/features/inspections/schema";
import * as service from "@/features/inspections/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createInspectionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: inspectionSchema,
  handler: service.createInspection,
});

export const updateInspectionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: updateInspectionSchema,
  handler: (context, { values, ...target }) => service.updateInspection(context, target, values),
});

export const removeInspectionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: versionedId,
  handler: service.removeInspection,
});

export const requestInspectionApprovalAction = authorizedMutation({
  permission: "inspections.edit",
  schema: versionedId,
  handler: service.requestInspectionApproval,
});

export const withdrawInspectionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: versionedId,
  handler: service.withdrawInspection,
});

export const approveInspectionAction = authorizedMutation({
  permission: "inspections.approve",
  schema: versionedId,
  handler: service.approveInspection,
});

export const rejectInspectionAction = authorizedMutation({
  permission: "inspections.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectInspection(context, target, reason),
});

export const cancelInspectionAction = authorizedMutation({
  permission: ["inspections.edit", "inspections.approve"],
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelInspection(context, target, reason),
});
