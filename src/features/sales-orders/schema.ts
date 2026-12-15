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

/** 在庫と連動しない受注は、出荷を登録せずに売上にするため、終わった状態を「売上計上済」と表示する */
export const salesOrderStatusOf = ({ status, linksInventory }: { status: SalesOrderStatus; linksInventory: boolean }) =>
  status === "COMPLETED" && !linksInventory ? { ...SALES_ORDER_STATUS.COMPLETED, label: "売上計上済" } : SALES_ORDER_STATUS[status];

const line = z
  .object({
    ...salesLineFields,
    itemId: optionalId,
    /** 見積から登録した場合の、元の明細。見積の工程を指示書に引き継ぐ */
    quotationLineId: optionalId.default(null),
    dueDate: requiredDate("納期"),
  })
  .superRefine((value, context) => {
    // 見積した新規品は、受注を登録するときに製品を作るため、選ばなくてもよい
    if (value.itemId || (value.quotationLineId && value.name)) return;
    context.addIssue({ code: "custom", path: ["itemId"], message: "製品を選択してください" });
  }, evenIfUnreadable);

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

/** 確定した受注のうち、次の仕事を待っているもの。指示書と、完成した製品の数から判断する */
export const WAITING_ORDER_LABELS = {
  UNINSTRUCTED: { label: "指示書待ち" },
  SALEABLE: { label: "売上待ち" },
} as const;

export const salesOrderListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(
    ["ALL", "LATE", "UNINSTRUCTED", "SALEABLE", ...statuses] as [
      "ALL",
      "LATE",
      "UNINSTRUCTED",
      "SALEABLE",
      ...SalesOrderStatus[],
    ],
    "ALL",
  ),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "orderDate", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type SalesOrderListParams = z.output<typeof salesOrderListSchema>;
