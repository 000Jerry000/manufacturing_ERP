import { z } from "zod";
import type { ItemType } from "@/generated/prisma/enums";
import { decimal, integer, optionalText, requiredText } from "@/lib/fields";

export const ITEM_TYPE_LABELS: Record<ItemType, string> = { PRODUCT: "製品", MATERIAL: "材料" };

export const UNITS = ["個", "本", "枚", "台", "セット", "式", "kg", "g", "m", "mm", "L", "缶", "箱"] as const;

/** 重さや長さのように、小数で量る単位 */
const MEASURED_UNITS: readonly string[] = ["kg", "g", "m", "mm", "L"];

/** 個数で数え、端数を認めない単位かどうか */
export const isCountedUnit = (unit: string) => !MEASURED_UNITS.includes(unit);

/** 「2.5個」のように、単位に合わない端数がないか */
export const fitsUnit = (quantity: { toString(): string }, unit: string) =>
  !isCountedUnit(unit) || !/\.\d*[1-9]/.test(quantity.toString());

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
