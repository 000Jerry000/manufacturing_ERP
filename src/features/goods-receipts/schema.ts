import { z } from "zod";
import { decimal, optionalDecimal, optionalText, requiredDate, requiredId, versionNumber } from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { toDecimal } from "@/lib/money";

const quantity = { integerDigits: 11, scale: 3 };

const line = z
  .object({
    purchaseOrderLineId: z.uuid(),
    /** 空欄は、今回は届いていないことを表す */
    deliveredQuantity: optionalDecimal({ label: "納品数", ...quantity }).transform((value) => value ?? "0"),
    rejectedQuantity: decimal({ label: "返品数", ...quantity }),
    rejectReason: optionalText(200),
  })
  .superRefine((value, context) => {
    const rejected = toDecimal(value.rejectedQuantity);
    if (rejected.gt(toDecimal(value.deliveredQuantity))) {
      context.addIssue({ code: "custom", path: ["rejectedQuantity"], message: "納品数以下で入力してください" });
    }
    if (rejected.gt(0) && !value.rejectReason) {
      context.addIssue({ code: "custom", path: ["rejectReason"], message: "返品の理由を入力してください" });
    }
  });

export const goodsReceiptSchema = z
  .object({
    purchaseOrderId: z.uuid(),
    orderVersion: versionNumber,
    warehouseId: requiredId("入庫先の倉庫"),
    receiptDate: requiredDate("入荷日"),
    deliveryNoteNumber: optionalText(50),
    notes: optionalText(1000),
    lines: z.array(line).min(1).max(100),
  })
  .refine((value) => value.lines.some((row) => row.deliveredQuantity !== "0"), {
    path: ["lines"],
    message: "届いた明細の納品数を入力してください",
  });

export type GoodsReceiptFormValues = z.input<typeof goodsReceiptSchema>;
export type GoodsReceiptInput = z.output<typeof goodsReceiptSchema>;

export const goodsReceiptListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  warehouse: listParams.id,
  status: listParams.choice(["ALL", "ACTIVE", "RETURNED", "CANCELLED"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "receiptDate", "amount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type GoodsReceiptListParams = z.output<typeof goodsReceiptListSchema>;

export const EXPECTED_DUE_LABELS = {
  LATE: "納期遅れ",
  TODAY: "今日まで",
  WEEK: "今日から7日以内",
} as const;

export const expectedReceiptListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  type: listParams.choice(["ALL", "MATERIAL", "SUBCONTRACT"], "ALL"),
  due: listParams.choice(["ALL", "LATE", "TODAY", "WEEK"], "ALL"),
  sort: listParams.choice(["dueDate", "number", "supplier"], "dueDate"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ExpectedReceiptListParams = z.output<typeof expectedReceiptListSchema>;
