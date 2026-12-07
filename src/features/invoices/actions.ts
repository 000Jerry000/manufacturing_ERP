"use server";

import { createInvoicesSchema } from "@/features/invoices/schema";
import { cancelInvoice, createInvoices } from "@/features/invoices/service";
import { reasonInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createInvoicesAction = authorizedMutation({
  permission: "invoices.edit",
  schema: createInvoicesSchema,
  handler: createInvoices,
});

/** 得意先に渡した請求書を取り消すため、承認の権限を必要とする */
export const cancelInvoiceAction = authorizedMutation({
  permission: "invoices.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => cancelInvoice(context, target, reason),
});
