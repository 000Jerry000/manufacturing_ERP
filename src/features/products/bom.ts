import { isCountedUnit } from "@/features/items/schema";
import { Prisma } from "@/generated/prisma/client";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

type BomQuantity = { quantity: Prisma.Decimal; lossRate: Prisma.Decimal };

/** ロスを見込んだ必要数(製品 1 単位あたり)= 数量 ×(1 + ロス率) */
export function requiredQuantity({ quantity, lossRate }: BomQuantity): Prisma.Decimal {
  return quantity.mul(lossRate.div(100).add(1));
}

/** 製品を作る数に対する、部材の必要数。個数で数える部材は端数を使えないため、切り上げる */
export const requirementFor = (line: BomQuantity, unit: string, quantity: DecimalInput): Decimal =>
  toDecimal(requiredQuantity(line))
    .mul(toDecimal(quantity))
    .toDecimalPlaces(isCountedUnit(unit) ? 0 : 3, Decimal.ROUND_UP);

/** 製品 1 単位あたりの標準部材費(円、小数第 3 位を四捨五入) */
export function standardMaterialCost(
  lines: (BomQuantity & { component: { standardCost: Prisma.Decimal } })[],
): Prisma.Decimal {
  return lines
    .reduce(
      (total, line) => total.add(requiredQuantity(line).mul(line.component.standardCost)),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
