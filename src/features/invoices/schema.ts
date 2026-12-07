import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import { optionalText, requiredDate } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const INVOICE_STATUS = {
  UNPAID: { label: "未入金", tone: "info" },
  PARTIAL: { label: "一部入金", tone: "warning" },
  OVERDUE: { label: "期限超過", tone: "danger" },
  PAID: { label: "入金済", tone: "success" },
  CANCELLED: { label: "取消", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type InvoiceStatus = keyof typeof INVOICE_STATUS;

/** 締日が来た得意先ごとに、まとめて作成する */
export const createInvoicesSchema = z.object({
  issueDate: requiredDate("請求日"),
  notes: optionalText(500),
  targets: z
    .array(z.object({ customerId: z.uuid(), closingDate: z.iso.date() }))
    .min(1, "請求する得意先を選択してください")
    .max(200),
});

export type CreateInvoicesInput = z.output<typeof createInvoicesSchema>;

const statuses = Object.keys(INVOICE_STATUS) as InvoiceStatus[];

export const invoiceListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "OPEN", ...statuses] as ["ALL", "OPEN", ...InvoiceStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "closingDate", "dueDate", "totalAmount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type InvoiceListParams = z.output<typeof invoiceListSchema>;

export const closingSchema = z.object({ date: listParams.date });

export const ledgerSchema = z.object({ from: listParams.date, to: listParams.date });
