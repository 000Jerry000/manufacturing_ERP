import { z } from "zod";
import { EMPTY_STEP, type StepValues } from "@/features/process-steps/schema";
import { UNITS } from "@/features/items/schema";
import { decimal, optionalDecimal, optionalText, positiveDecimal } from "@/lib/fields";
import { TAX_RATES, toDecimal } from "@/lib/money";

/** 見積・受注・発注の明細行に共通する入力。画面では、使わない項目も空文字で持つ */
export type LineValues = {
  itemId: string;
  name: string;
  specification: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  /** 値引率(%)。見積と受注だけで使う */
  discountRate: string;
  taxRate: string;
  dueDate: string;
  notes: string;
  /** 外注加工の発注だけで使う、対象の工程 */
  operationId?: string;
  /** 購買依頼から作った発注だけで使う、元の明細 */
  requestLineId?: string;
  /** 購買依頼だけで使う、希望の仕入先 */
  supplierId?: string;
  /** 見積から作った受注だけで使う、元の見積の明細 */
  quotationLineId?: string;
  /** 見積だけで使う、工程ごとの計算 */
  processes?: StepValues[];
  materialUnitCost?: string;
  profitRate?: string;
};

export const EMPTY_LINE: LineValues = {
  itemId: "",
  name: "",
  specification: "",
  quantity: "1",
  unit: "個",
  unitPrice: "",
  discountRate: "",
  taxRate: "10",
  dueDate: "",
  notes: "",
};

/** 工程ごとに計算する見積の、新しい明細 */
export const emptyCalculatedLine = (profitRate: number) => ({
  ...EMPTY_LINE,
  processes: [EMPTY_STEP],
  materialUnitCost: "",
  profitRate: String(profitRate),
});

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

/** 見積と受注の明細。空欄の値引率は 0 にする */
export const salesLineFields = {
  ...lineFields,
  discountRate: optionalDecimal({ label: "値引率", integerDigits: 3, scale: 2 })
    .transform((value) => value ?? "0")
    .refine((value) => toDecimal(value).lte(100), "100以下で入力してください"),
};

export const linesOf = <T extends z.ZodType>(line: T) =>
  z.array(line).min(1, "明細を1行以上入力してください").max(100, "明細は100行以内で入力してください");
