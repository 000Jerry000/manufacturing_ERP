"use server";

import {
  quotationSchema,
  submitQuotationSchema,
  updateQuotationSchema,
} from "@/features/quotations/schema";
import * as service from "@/features/quotations/service";
import { idInput, reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "quotations.edit";

export const createQuotationAction = authorizedMutation({
  permission,
  schema: quotationSchema,
  handler: service.createQuotation,
});

export const updateQuotationAction = authorizedMutation({
  permission,
  schema: updateQuotationSchema,
  handler: (context, { values, ...target }) => service.updateQuotation(context, target, values),
});

export const removeQuotationAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.removeQuotation,
});

export const duplicateQuotationAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    const created = await service.duplicateQuotation(context, id);
    return { href: `/quotations/${created.id}/edit` };
  },
});

export const requestQuotationApprovalAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.requestQuotationApproval,
});

export const confirmQuotationAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.confirmQuotation,
});

export const withdrawQuotationAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.withdrawQuotation,
});

export const approveQuotationAction = authorizedMutation({
  permission: "quotations.approve",
  schema: versionedId,
  handler: service.approveQuotation,
});

export const approveQuotationsAction = authorizedMutation(bulk("quotations.approve", service.approveQuotation));

export const rejectQuotationAction = authorizedMutation({
  permission: "quotations.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.rejectQuotation(context, target, reason),
});

export const submitQuotationAction = authorizedMutation({
  permission,
  schema: submitQuotationSchema,
  handler: (context, { submittedOn, ...target }) =>
    service.submitQuotation(context, target, submittedOn),
});

export const loseQuotationAction = authorizedMutation({
  permission,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.loseQuotation(context, target, reason),
});

export const reopenQuotationAction = authorizedMutation({
  permission,
  schema: versionedId,
  handler: service.reopenQuotation,
});
