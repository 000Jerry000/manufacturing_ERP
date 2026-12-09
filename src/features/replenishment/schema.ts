import { z } from "zod";
import { URGENCY, type Urgency } from "@/features/replenishment/calc";
import { positiveDecimal } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

/** 手配の提案から、購買依頼か発注を作る */
export const reorderSchema = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: positiveDecimal({ label: "手配する数", integerDigits: 11, scale: 3 }),
      }),
    )
    .min(1, "手配する材料を選択してください")
    .max(200),
});

export type ReorderLine = z.output<typeof reorderSchema>["lines"][number];

const urgencies = Object.keys(URGENCY) as Urgency[];

export const suggestionListSchema = z.object({
  q: listParams.text,
  urgency: listParams.choice(["ALL", ...urgencies] as ["ALL", ...Urgency[]], "ALL"),
  category: listParams.code,
  supplier: listParams.id,
  sort: listParams.choice(["orderBy", "code", "amount"], "orderBy"),
  dir: listParams.direction("asc"),
});

export type SuggestionListParams = z.output<typeof suggestionListSchema>;
