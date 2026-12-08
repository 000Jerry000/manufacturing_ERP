import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { PurchaseRequestSource, PurchaseRequestStatus } from "@/generated/prisma/enums";
import { lineFields, linesOf } from "@/lib/document-lines";
import {
  evenIfUnreadable,
  optionalDecimal,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  requiredText,
  selectableId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

/** 承認したあとの進み具合は、明細に結び付く発注から求める */
export const PURCHASE_REQUEST_PROGRESS = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  WAITING: { label: "発注待ち", tone: "info" },
  PARTIAL: { label: "一部発注", tone: "info" },
  ORDERED: { label: "発注済", tone: "success" },
  CLOSED: { label: "打ち切り", tone: "neutral" },
  CANCELLED: { label: "取消", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type PurchaseRequestProgress = keyof typeof PURCHASE_REQUEST_PROGRESS;

export const PURCHASE_REQUEST_STATUS_LABELS: Record<PurchaseRequestStatus, string> = {
  DRAFT: "作成中",
  PENDING: "承認待ち",
  APPROVED: "承認済",
  CLOSED: "打ち切り",
  CANCELLED: "取消",
};

export const PURCHASE_REQUEST_SOURCE_LABELS: Record<PurchaseRequestSource, string> = {
  MANUAL: "画面で入力",
  REORDER: "手配の提案から作成",
  PRODUCTION: "製造指示の不足から作成",
};

const line = z
  .object({
    name: lineFields.name,
    specification: lineFields.specification,
    quantity: lineFields.quantity,
    unit: lineFields.unit,
    notes: lineFields.notes,
    itemId: optionalId,
    /** 空欄のときは、材料の標準仕入単価を見込みにする */
    unitPrice: optionalDecimal({ label: "見込みの単価", integerDigits: 12, scale: 2 }),
    /** 発注の明細と同じ入力欄を使うため、項目名は納期に合わせる */
    dueDate: requiredDate("希望納期"),
    supplierId: optionalId,
  })
  .superRefine((value, context) => {
    if (!value.itemId && !value.name) {
      context.addIssue({ code: "custom", path: ["name"], message: "品名を入力するか、材料を選択してください" });
    }
  }, evenIfUnreadable);

export const purchaseRequestSchema = z
  .object({
    requestDate: requiredDate("依頼日"),
    departmentId: selectableId,
    purpose: requiredText("使い道・理由", 200),
    notes: optionalText(1000),
    lines: linesOf(line),
  })
  .superRefine((value, context) => {
    value.lines.forEach((row, index) => {
      if (row.dueDate < value.requestDate) {
        context.addIssue({
          code: "custom",
          path: ["lines", index, "dueDate"],
          message: "依頼日以降の日付を入力してください",
        });
      }
    });
  }, evenIfUnreadable);

export const updatePurchaseRequestSchema = versionedInput(purchaseRequestSchema);

export type PurchaseRequestFormValues = z.input<typeof purchaseRequestSchema>;
export type PurchaseRequestInput = z.output<typeof purchaseRequestSchema>;

/** 承認された依頼の明細を選び、仕入先ごとの発注書にする */
export const orderRequestLinesSchema = z.object({
  lines: z
    .array(z.object({ id: z.uuid(), supplierId: requiredId("仕入先") }))
    .min(1, "発注する明細を選択してください")
    .max(200),
});

export type OrderRequestLinesInput = z.output<typeof orderRequestLinesSchema>;

export const purchaseRequestListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "DRAFT", "PENDING", "WAITING", "ORDERED", "CLOSED", "CANCELLED"], "ALL"),
  source: listParams.choice(["ALL", "MANUAL", "REORDER", "PRODUCTION"], "ALL"),
  department: listParams.id,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "requestDate", "totalAmount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PurchaseRequestListParams = z.output<typeof purchaseRequestListSchema>;

export const waitingLineListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["desiredDate", "number"], "desiredDate"),
  dir: listParams.direction("asc"),
});

export type WaitingLineListParams = z.output<typeof waitingLineListSchema>;
