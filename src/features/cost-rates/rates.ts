import type { OverheadMethod } from "@/generated/prisma/enums";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 原価の基準から、時間単価を求める計算 */

type Allocation = { overheadMethod: OverheadMethod; overheadRate: DecimalInput };

const toRate = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** 作業 1 時間あたりの製造間接費。材料費に対して配賦する場合は、時間では計算しない */
export function hourlyOverheadOf(
  policy: Allocation,
  rates: { laborRate: DecimalInput; overheadRate: DecimalInput },
): Decimal {
  switch (policy.overheadMethod) {
    case "PROCESS_HOUR":
      return toDecimal(rates.overheadRate);
    case "COMMON_HOUR":
      return toDecimal(policy.overheadRate);
    case "LABOR_COST":
      return toRate(toDecimal(rates.laborRate).mul(toDecimal(policy.overheadRate)).div(100));
    case "MATERIAL_COST":
      return new Decimal(0);
  }
}

/** 材料費に対して配賦する製造間接費 */
export const materialOverheadOf = (policy: Allocation, materialCost: DecimalInput): Decimal =>
  policy.overheadMethod === "MATERIAL_COST"
    ? toDecimal(materialCost).mul(toDecimal(policy.overheadRate)).div(100)
    : new Decimal(0);

/** 作業時間から求める原価。時間外の分だけ、労務費に割増を加える */
export function workCostOf(
  time: { minutes: number; overtimeMinutes: number },
  rates: { laborRate: DecimalInput; overheadRate: DecimalInput; overtimePremium: DecimalInput },
) {
  const premiumMinutes = toDecimal(time.overtimeMinutes).mul(toDecimal(rates.overtimePremium)).div(100);
  const cost = (minutes: Decimal, rate: DecimalInput) =>
    toRate(minutes.mul(toDecimal(rate)).div(60)).toString();
  return {
    laborCost: cost(toDecimal(time.minutes).add(premiumMinutes), rates.laborRate),
    overheadCost: cost(toDecimal(time.minutes), rates.overheadRate),
  };
}
