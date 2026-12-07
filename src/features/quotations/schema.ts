import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { QuotationStatus } from "@/generated/prisma/enums";
import { lineFields, linesOf } from "@/lib/document-lines";
import {
  optionalDate,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  requiredText,
  versionedId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const QUOTATION_STATUS: Record<QuotationStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "承認済", tone: "info" },
  SUBMITTED: { label: "提出済", tone: "info" },
  ORDERED: { label: "受注", tone: "success" },
  LOST: { label: "失注", tone: "danger" },
};

const line = z.object({ ...lineFields, itemId: optionalId }).superRefine((value, context) => {
  if (!value.itemId && !value.name) {
    context.addIssue({ code: "custom", path: ["name"], message: "品名を入力するか、製品を選択してください" });
  }
});

export const quotationSchema = z
  .object({
    customerId: requiredId("得意先"),
    salesRepId: optionalId,
    subject: requiredText("件名", 100),
    inquiryDate: optionalDate,
    inquiryNotes: optionalText(1000),
    issueDate: requiredDate("見積日"),
    validUntil: requiredDate("有効期限"),
    deliveryTerms: optionalText(100),
    deliveryPlace: optionalText(200),
    paymentTerms: optionalText(100),
    notes: optionalText(1000),
    internalNotes: optionalText(1000),
    lines: linesOf(line),
  })
  .refine((value) => value.validUntil >= value.issueDate, {
    path: ["validUntil"],
    message: "見積日以降の日付を入力してください",
  });

export const updateQuotationSchema = versionedInput(quotationSchema);

export const submitQuotationSchema = versionedId.extend({ submittedOn: requiredDate("提出日") });

export type QuotationFormValues = z.input<typeof quotationSchema>;
export type QuotationInput = z.output<typeof quotationSchema>;

const statuses = Object.keys(QUOTATION_STATUS) as QuotationStatus[];

export const quotationListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...QuotationStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "issueDate", "validUntil", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type QuotationListParams = z.output<typeof quotationListSchema>;
