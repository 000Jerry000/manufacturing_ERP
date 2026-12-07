import { z } from "zod";
import { UNITS } from "@/features/items/schema";
import { decimal, optionalText, positiveDecimal } from "@/lib/fields";
import { TAX_RATES } from "@/lib/money";

/** 見積・受注・発注の明細行に共通する入力。画面では、使わない項目も空文字で持つ */
export type LineValues = {
  itemId: string;
  name: string;
  specification: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  taxRate: string;
  dueDate: string;
  notes: string;
  /** 外注加工の発注だけで使う、対象の工程 */
  operationId?: string;
};

export const EMPTY_LINE: LineValues = {
  itemId: "",
  name: "",
  specification: "",
  quantity: "1",
  unit: "個",
  unitPrice: "",
  taxRate: "10",
  dueDate: "",
  notes: "",
};

export const lineFields = {
  name: optionalText(100),
  specification: optionalText(100),
  quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
  unit: z.enum(UNITS, "単位を選択してください"),
  unitPrice: decimal({ label: "単価", integerDigits: 12, scale: 2 }),
  taxRate: z
    .string()
    .refine((value) => TAX_RATES.some((rate) => String(rate) === value), "税率を選択してください")
    .transform(Number),
  /** 納期を使わない伝票では空文字のまま。受注と発注では必須に上書きする */
  dueDate: z.string(),
  notes: optionalText(200),
};

export const linesOf = <T extends z.ZodType>(line: T) =>
  z.array(line).min(1, "明細を1行以上入力してください").max(100, "明細は100行以内で入力してください");
