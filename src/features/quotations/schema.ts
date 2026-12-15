import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { QuotationStatus } from "@/generated/prisma/enums";
import { processStepsSchema } from "@/features/process-steps/schema";
import { linesOf, salesLineFields } from "@/lib/document-lines";
import {
  evenIfUnreadable,
  optionalDate,
  optionalDecimal,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  requiredText,
  versionedId,
  versionedInput,
} from "@/lib/fields";
import { toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";

export const QUOTATION_STATUS: Record<QuotationStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  REJECTED: { label: "差戻し", tone: "danger" },
  APPROVED: { label: "承認済", tone: "info" },
  SUBMITTED: { label: "提出済", tone: "info" },
  ORDERED: { label: "受注", tone: "success" },
  LOST: { label: "失注", tone: "danger" },
};

/** 画面に表示する状態。有効期限は日付だけで決まるため、期限切れは保存せずに求める */
export const QUOTATION_DISPLAY_STATUS = {
  ...QUOTATION_STATUS,
  EXPIRED: { label: "期限切れ", tone: "danger" },
} satisfies Record<string, { label: string; tone: StatusTone }>;

export type QuotationDisplayStatus = keyof typeof QUOTATION_DISPLAY_STATUS;

/** 内容を編集し、承認を申請できる状態 */
export const EDITABLE_QUOTATION_STATUSES: readonly QuotationStatus[] = ["DRAFT", "REJECTED"];
/** 得意先の返事を待っている状態。受注か失注になるか、有効期限が過ぎるまで続く */
export const OFFERED_QUOTATION_STATUSES: readonly QuotationStatus[] = ["APPROVED", "SUBMITTED"];

export const quotationStatusOf = (
  row: { status: QuotationStatus; validUntil: Date },
  today: string,
): QuotationDisplayStatus =>
  OFFERED_QUOTATION_STATUSES.includes(row.status) && toIsoDate(row.validUntil) < today ? "EXPIRED" : row.status;

const line = z
  .object({
    ...salesLineFields,
    itemId: optionalId,
    /** 工程ごとの見積計算。計算せずに単価を決めた明細では空 */
    processes: processStepsSchema.default([]),
    materialUnitCost: optionalDecimal({
      label: "材料費",
      integerDigits: 12,
      scale: 2,
    })
      .transform((value) => value ?? "0")
      .default("0"),
    profitRate: optionalDecimal({
      label: "管理費と利益",
      integerDigits: 3,
      scale: 2,
    })
      .transform((value) => value ?? "0")
      .default("0"),
  })
  .superRefine((value, context) => {
    if (!value.itemId && !value.name) {
      context.addIssue({
        code: "custom",
        path: ["name"],
        message: "品名を入力するか、製品を選択してください",
      });
    }
  }, evenIfUnreadable);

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
    ...evenIfUnreadable,
  });

export const updateQuotationSchema = versionedInput(quotationSchema);

export const submitQuotationSchema = versionedId.extend({ submittedOn: requiredDate("提出日") });

export type QuotationFormValues = z.input<typeof quotationSchema>;
export type QuotationInput = z.output<typeof quotationSchema>;

/** 状態を組み合わせた絞り込み */
export const QUOTATION_FILTERS = { OPEN: { label: "進行中(承認待ち・承認済・提出済)" } };

const statuses = Object.keys(QUOTATION_DISPLAY_STATUS) as QuotationDisplayStatus[];

export const quotationListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "OPEN", ...statuses] as ["ALL", "OPEN", ...QuotationDisplayStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "issueDate", "validUntil", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type QuotationListParams = z.output<typeof quotationListSchema>;
