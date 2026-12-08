import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { SalesOrderStatus } from "@/generated/prisma/enums";
import { linesOf, salesLineFields } from "@/lib/document-lines";
import {
  evenIfUnreadable,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const SALES_ORDER_STATUS: Record<SalesOrderStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "未確定", tone: "neutral" },
  PENDING: { label: "与信承認待ち", tone: "warning" },
  CONFIRMED: { label: "確定", tone: "info" },
  COMPLETED: { label: "出荷完了", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

const line = z.object({ ...salesLineFields, itemId: requiredId("製品"), dueDate: requiredDate("納期") });

export const salesOrderSchema = z
  .object({
    customerId: requiredId("得意先"),
    quotationId: optionalId,
    customerOrderNumber: optionalText(50),
    salesRepId: optionalId,
    subject: requiredText("件名", 100),
    orderDate: requiredDate("受注日"),
    deliveryPlace: optionalText(200),
    notes: optionalText(1000),
    internalNotes: optionalText(1000),
    lines: linesOf(line),
  })
  .superRefine((value, context) => {
    value.lines.forEach((row, index) => {
      if (row.dueDate < value.orderDate) {
        context.addIssue({
          code: "custom",
          path: ["lines", index, "dueDate"],
          message: "受注日以降の日付を入力してください",
        });
      }
    });
  }, evenIfUnreadable);

export const updateSalesOrderSchema = versionedInput(salesOrderSchema);

export type SalesOrderFormValues = z.input<typeof salesOrderSchema>;
export type SalesOrderInput = z.output<typeof salesOrderSchema>;

const statuses = Object.keys(SALES_ORDER_STATUS) as SalesOrderStatus[];

export const salesOrderListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "LATE", ...statuses] as ["ALL", "LATE", ...SalesOrderStatus[]], "ALL"),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "orderDate", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type SalesOrderListParams = z.output<typeof salesOrderListSchema>;
