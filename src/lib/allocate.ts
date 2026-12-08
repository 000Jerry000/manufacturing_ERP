import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 必要な数を、並んだ順に割り振る。足りない分は rest に残る */
export function takeInOrder<Row extends { quantity: DecimalInput }>(rows: readonly Row[], quantity: DecimalInput) {
  let rest = toDecimal(quantity);
  const parts = rows.flatMap((row) => {
    const taken = Decimal.min(toDecimal(row.quantity), rest);
    if (taken.lte(0)) return [];
    rest = rest.sub(taken);
    return [{ row, quantity: taken }];
  });
  return { parts, rest };
}
