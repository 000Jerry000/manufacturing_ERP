import { Decimal, toDecimal } from "@/lib/money";

/** 在庫の評価額。円未満は四捨五入する */
export const valueOf = (quantity: Decimal, unitCost: Decimal) => quantity.mul(unitCost).toDecimalPlaces(0);

/**
 * 品目の在庫金額を、倉庫やロットごとの行に分ける。
 * 行ごとに端数を処理すると合計が合わなくなるため、ここまでの累計との差を行の金額にする。
 */
export function splitValue(rows: readonly { quantity: { toString(): string } }[], unitCost: Decimal): Decimal[] {
  let before = new Decimal(0);
  return rows.map((row) => {
    const after = before.add(toDecimal(row.quantity));
    const value = valueOf(after, unitCost).sub(valueOf(before, unitCost));
    before = after;
    return value;
  });
}
