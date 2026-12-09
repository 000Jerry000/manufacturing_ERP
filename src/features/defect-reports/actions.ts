"use server";

import {
  addActionSchema,
  closeReportSchema,
  completeActionSchema,
  defectReportSchema,
  investigationSchema,
  returnActionSchema,
  updateDefectReportSchema,
  verifyActionSchema,
} from "@/features/defect-reports/schema";
import * as service from "@/features/defect-reports/service";
import { idInput, reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createDefectReportAction = authorizedMutation({
  permission: "inspections.edit",
  schema: defectReportSchema,
  handler: service.createDefectReport,
});

export const updateDefectReportAction = authorizedMutation({
  permission: "inspections.edit",
  schema: updateDefectReportSchema,
  handler: (context, { values, ...target }) => service.updateDefectReport(context, target, values),
});

export const investigateDefectAction = authorizedMutation({
  permission: "inspections.edit",
  schema: investigationSchema,
  handler: service.investigateDefect,
});

export const addCorrectiveActionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: addActionSchema,
  handler: service.addCorrectiveAction,
});

export const completeCorrectiveActionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: completeActionSchema,
  handler: service.completeCorrectiveAction,
});

export const removeCorrectiveActionAction = authorizedMutation({
  permission: "inspections.edit",
  schema: idInput,
  handler: service.removeCorrectiveAction,
});

export const verifyCorrectiveActionAction = authorizedMutation({
  permission: "inspections.approve",
  schema: verifyActionSchema,
  handler: service.verifyCorrectiveAction,
});

export const returnCorrectiveActionAction = authorizedMutation({
  permission: "inspections.approve",
  schema: returnActionSchema,
  handler: service.returnCorrectiveAction,
});

export const closeDefectReportAction = authorizedMutation({
  permission: "inspections.approve",
  schema: closeReportSchema,
  handler: (context, { closeNotes, ...target }) => service.closeDefectReport(context, target, closeNotes),
});

export const reopenDefectReportAction = authorizedMutation({
  permission: "inspections.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.reopenDefectReport(context, target, reason),
});

export const cancelDefectReportAction = authorizedMutation({
  permission: "inspections.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.cancelDefectReport(context, target, reason),
});
