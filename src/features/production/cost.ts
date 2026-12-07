import { Decimal, type DecimalInput, sum, toDecimal } from "@/lib/money";

/** 製造原価の計算。計画と実績で同じ関数を使う */

export type OperationRates = {
  isOutsourced: boolean;
  laborRate: DecimalInput;
  overheadRate: DecimalInput;
  outsourceUnitPrice: DecimalInput;
};

/** 作業時間(分)に時間単価をかける */
export const timeCost = (minutes: DecimalInput, hourlyRate: DecimalInput): Decimal =>
  toDecimal(minutes).mul(toDecimal(hourlyRate)).div(60);

export const plannedMinutesOf = (
  step: { setupMinutes: DecimalInput; runMinutes: DecimalInput },
  quantity: DecimalInput,
): Decimal =>
  toDecimal(step.setupMinutes)
    .add(toDecimal(step.runMinutes).mul(toDecimal(quantity)))
    .toDecimalPlaces(1, Decimal.ROUND_HALF_UP);

export function operationCost(rates: OperationRates, minutes: DecimalInput, quantity: DecimalInput) {
  const zero = new Decimal(0);
  return rates.isOutsourced
    ? { labor: zero, overhead: zero, outsourcing: toDecimal(rates.outsourceUnitPrice).mul(toDecimal(quantity)) }
    : { labor: timeCost(minutes, rates.laborRate), overhead: timeCost(minutes, rates.overheadRate), outsourcing: zero };
}

export const roundYen = (value: Decimal) => value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

export type CostBreakdown = { material: Decimal; labor: Decimal; overhead: Decimal; outsourcing: Decimal };

export const totalCost = (cost: CostBreakdown) =>
  sum([cost.material, cost.labor, cost.overhead, cost.outsourcing]);
