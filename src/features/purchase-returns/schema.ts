import { z } from "zod";
import { optionalDecimal, optionalText, requiredDate, requiredId, requiredText, versionNumber } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const RETURN_HANDLING_LABELS = {
  REPLACE: "代替品を受け取る",
  REFUND: "代金を引いてもらう",
} as const;

export type ReturnHandling = keyof typeof RETURN_HANDLING_LABELS;

export const handlingOf = ({ isReplacement }: { isReplacement: boolean }): ReturnHandling =>
  isReplacement ? "REPLACE" : "REFUND";

export const purchaseReturnSchema = z
  .object({
    goodsReceiptId: z.uuid(),
    receiptVersion: versionNumber,
    warehouseId: requiredId("返品する品物のある倉庫"),
    returnDate: requiredDate("返品日"),
    reason: requiredText("返品の理由", 200),
    handling: z.enum(["REPLACE", "REFUND"], "返品後の扱いを選択してください"),
    notes: optionalText(1000),
    lines: z
      .array(
        z.object({
          goodsReceiptLineId: z.uuid(),
          /** 空欄は、返品しないことを表す */
          quantity: optionalDecimal({ label: "返品数", integerDigits: 11, scale: 3 }).transform((value) => value ?? "0"),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((value) => value.lines.some((row) => row.quantity !== "0"), {
    path: ["lines"],
    message: "返品する明細の数量を入力してください",
  });

export type PurchaseReturnFormValues = z.input<typeof purchaseReturnSchema>;
export type PurchaseReturnInput = z.output<typeof purchaseReturnSchema>;

export const purchaseReturnListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  handling: listParams.choice(["ALL", "REPLACE", "REFUND"], "ALL"),
  status: listParams.choice(["ALL", "ACTIVE", "CANCELLED"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "returnDate", "amount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PurchaseReturnListParams = z.output<typeof purchaseReturnListSchema>;
