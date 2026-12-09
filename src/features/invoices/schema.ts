import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { BillingType } from "@/generated/prisma/enums";
import { isoDate, optionalText, requiredDate, requiredId } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";

export const INVOICE_STATUS = {
  UNPAID: { label: "未入金", tone: "info" },
  PARTIAL: { label: "一部入金", tone: "warning" },
  OVERDUE: { label: "期限超過", tone: "danger" },
  PAID: { label: "入金済", tone: "success" },
  CANCELLED: { label: "取消", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type InvoiceStatus = keyof typeof INVOICE_STATUS;

export const BILLING_TYPE_LABELS: Record<BillingType, string> = { CLOSING: "締め請求", INDIVIDUAL: "都度請求" };

/** 何に対する請求か。「2026/11/30締め」か「都度請求」 */
export const billingLabel = (row: { billingType: BillingType; closingDate: Date }) =>
  row.billingType === "INDIVIDUAL" ? BILLING_TYPE_LABELS.INDIVIDUAL : `${formatDate(row.closingDate)}締め`;

/** 締日が来た得意先ごとに、まとめて作成する */
export const createInvoicesSchema = z.object({
  issueDate: requiredDate("請求日"),
  notes: optionalText(500),
  targets: z
    .array(z.object({ customerId: z.uuid(), closingDate: isoDate }))
    .min(1, "請求する得意先を選択してください")
    .max(200),
});

export type CreateInvoicesInput = z.output<typeof createInvoicesSchema>;

/** 選んだ売上だけを、締日を待たずに請求する */
export const individualInvoiceSchema = z
  .object({
    customerId: requiredId("得意先"),
    issueDate: requiredDate("請求日"),
    dueDate: requiredDate("支払期限"),
    notes: optionalText(500),
    saleIds: z.array(z.uuid()).min(1, "請求する売上を選択してください").max(200, "売上は200件以内で選択してください"),
  })
  .refine((value) => value.dueDate >= value.issueDate, {
    path: ["dueDate"],
    message: "請求日以降の日付を入力してください",
  });

export type IndividualInvoiceInput = z.output<typeof individualInvoiceSchema>;

const statuses = Object.keys(INVOICE_STATUS) as InvoiceStatus[];
const billingTypes = Object.keys(BILLING_TYPE_LABELS) as BillingType[];

export const invoiceListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "OPEN", ...statuses] as ["ALL", "OPEN", ...InvoiceStatus[]], "ALL"),
  type: listParams.choice(["ALL", ...billingTypes] as ["ALL", ...BillingType[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "closingDate", "dueDate", "totalAmount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type InvoiceListParams = z.output<typeof invoiceListSchema>;

export const closingSchema = z.object({ date: listParams.date });

export const individualParams = z.object({
  customer: z.uuid().optional().catch(undefined),
  /** 最初に選んでおく売上 */
  sale: z.uuid().optional().catch(undefined),
});

export const ledgerSchema = z.object({ from: listParams.date, to: listParams.date });
