import { z } from "zod";
import { decimal, optionalDecimal, requiredDate, requiredId, versionedId } from "@/lib/fields";

const quantity = { integerDigits: 11, scale: 3 };

/** 部材ごとの、動かす数と倉庫 */
const lines = z
  .array(
    z.object({
      materialId: z.uuid(),
      warehouseId: requiredId("倉庫"),
      /** 画面に表示した出庫済の数。表示したあとに、ほかの人が出し入れしていないかを確かめる */
      issued: decimal({ label: "出庫済の数", ...quantity }),
      /** 空欄は、今回は動かさないことを表す */
      quantity: optionalDecimal({ label: "数量", ...quantity }).transform((value) => value ?? "0"),
    }),
  )
  .max(100);

export const materialMovementSchema = z
  .object({
    productionOrderId: z.uuid(),
    /** ISSUE は倉庫から現場へ、RETURN は余った分を倉庫へ */
    direction: z.enum(["ISSUE", "RETURN"], "出庫か戻しかを選択してください"),
    movedOn: requiredDate("日付"),
    lines: lines.min(1),
  })
  .refine((value) => value.lines.some((line) => line.quantity !== "0"), {
    path: ["lines"],
    message: "数量を入力してください",
  });

export type MaterialMovementFormValues = z.input<typeof materialMovementSchema>;
export type MaterialMovementInput = z.output<typeof materialMovementSchema>;

/** 完成の登録。最終検査の承認と、完成までに使って、まだ出庫していない部材の消費 */
export const completionSchema = versionedId.extend({ lines });

export type CompletionFormValues = z.input<typeof completionSchema>;
export type MaterialConsumption = z.output<typeof completionSchema>["lines"][number];
