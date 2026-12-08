import type { SupplierRating } from "@/features/supplier-performance/schema";
import { type Decimal, type DecimalInput, toDecimal } from "@/lib/money";

export type RatingTargets = { supplierOnTimeTarget: DecimalInput; supplierDefectLimit: DecimalInput };

/** 納期遵守率と不良率(どちらも%)を、自社情報で決めた目標と比べる。入荷がなければ評価しない */
export function rateSupplier(
  { onTimeRate, defectRate }: { onTimeRate: Decimal | null; defectRate: Decimal | null },
  targets: RatingTargets,
): SupplierRating | null {
  if (!onTimeRate) return null;
  const isPunctual = onTimeRate.gte(toDecimal(targets.supplierOnTimeTarget));
  const isGood = !defectRate || defectRate.lte(toDecimal(targets.supplierDefectLimit));
  return isPunctual && isGood ? "A" : isPunctual || isGood ? "B" : "C";
}
