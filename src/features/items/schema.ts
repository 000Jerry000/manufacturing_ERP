import { z } from "zod";
import { decimal, integer, optionalText, requiredText } from "@/lib/fields";

export const UNITS = ["個", "本", "枚", "台", "セット", "式", "kg", "g", "m", "mm", "L", "缶", "箱"] as const;

export const UNIT_OPTIONS = UNITS.map((unit) => ({ value: unit, label: unit }));

/** 製品と材料に共通する入力項目(items テーブルの列) */
export const itemFields = {
  name: requiredText("品名", 100),
  unit: z.enum(UNITS, "単位を選択してください"),
  safetyStock: decimal({ label: "安全在庫", integerDigits: 11, scale: 3 }),
  leadTimeDays: integer("日数", 365),
  notes: optionalText(1000),
};

export const unitPrice = (label: string) => decimal({ label, integerDigits: 12, scale: 2 });
