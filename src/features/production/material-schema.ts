import { z } from "zod";
import { optionalDecimal, requiredDate, requiredId } from "@/lib/fields";

export const materialMovementSchema = z
  .object({
    productionOrderId: z.uuid(),
    /** ISSUE は倉庫から現場へ、RETURN は余った分を倉庫へ */
    direction: z.enum(["ISSUE", "RETURN"], "出庫か戻しかを選択してください"),
    movedOn: requiredDate("日付"),
    lines: z
      .array(
        z.object({
          materialId: z.uuid(),
          warehouseId: requiredId("倉庫"),
          /** 空欄は、今回は動かさないことを表す */
          quantity: optionalDecimal({ label: "数量", integerDigits: 11, scale: 3 }).transform((value) => value ?? "0"),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((value) => value.lines.some((line) => line.quantity !== "0"), {
    path: ["lines"],
    message: "数量を入力してください",
  });

export type MaterialMovementFormValues = z.input<typeof materialMovementSchema>;
export type MaterialMovementInput = z.output<typeof materialMovementSchema>;
