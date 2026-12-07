import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { PurchaseOrderStatus, PurchaseOrderType } from "@/generated/prisma/enums";
import { lineFields, linesOf } from "@/lib/document-lines";
import {
  enumOf,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const PURCHASE_ORDER_STATUS: Record<PurchaseOrderStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  ORDERED: { label: "発注済", tone: "info" },
  COMPLETED: { label: "入荷完了", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

export const PURCHASE_ORDER_TYPE_LABELS: Record<PurchaseOrderType, string> = {
  MATERIAL: "材料・部品",
  SUBCONTRACT: "外注加工",
};

/** 仕入先ごとの端数処理の違いは、仕入先の請求書と照合するときに調整する */
export const PURCHASE_TAX_ROUNDING = "FLOOR";

const line = z
  .object({
    ...lineFields,
    itemId: optionalId,
    /** 外注加工の場合の、対象の工程 */
    operationId: optionalId.default(null),
    dueDate: requiredDate("納期"),
  })
  .superRefine((value, context) => {
    if (!value.itemId && !value.name) {
      context.addIssue({ code: "custom", path: ["name"], message: "品名を入力するか、材料を選択してください" });
    }
  });

export const purchaseOrderSchema = z
  .object({
    type: enumOf(PURCHASE_ORDER_TYPE_LABELS, "区分"),
    supplierId: requiredId("仕入先"),
    orderDate: requiredDate("発注日"),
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
          message: "発注日以降の日付を入力してください",
        });
      }
    });
  });

export const updatePurchaseOrderSchema = versionedInput(purchaseOrderSchema);

/** 所要量の画面から、不足している材料をまとめて発注する */
export const orderShortagesSchema = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: positiveDecimal({ label: "発注数", integerDigits: 11, scale: 3 }),
      }),
    )
    .min(1, "発注する材料を選択してください")
    .max(200),
});

export const orderOperationSchema = z.object({ operationId: z.uuid() });

export type PurchaseOrderFormValues = z.input<typeof purchaseOrderSchema>;
export type PurchaseOrderInput = z.output<typeof purchaseOrderSchema>;

const statuses = Object.keys(PURCHASE_ORDER_STATUS) as PurchaseOrderStatus[];

export const purchaseOrderListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "LATE", ...statuses] as ["ALL", "LATE", ...PurchaseOrderStatus[]], "ALL"),
  type: listParams.choice(["ALL", "MATERIAL", "SUBCONTRACT"], "ALL"),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "orderDate", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PurchaseOrderListParams = z.output<typeof purchaseOrderListSchema>;
