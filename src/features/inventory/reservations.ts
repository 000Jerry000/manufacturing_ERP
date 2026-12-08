import { takeInOrder } from "@/lib/allocate";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

export type LotBucket = {
  quantity: DecimalInput;
  /** 出荷を待っている受注のために製造したロットでは、その明細と、まだ出荷していない数 */
  madeFor: { lineId: string; remaining: DecimalInput } | null;
};

/**
 * 品目の引当を、ロットに割り振る。受注のために製造したロットは、その受注に引き当てる。
 * 残りの引当は、渡された順(製造日の古い順)に割り振る。出庫するときの順番と同じ考え方にしている。
 * 結果は buckets と同じ並びの、引き当てた数。引当が在庫より多い分は含まれない。
 */
export function reserveLots(buckets: readonly LotBucket[], allocated: DecimalInput): Decimal[] {
  let rest = Decimal.max(toDecimal(allocated), 0);
  const remaining = new Map<string, Decimal>();
  const reserved = buckets.map(({ quantity, madeFor }) => {
    if (!madeFor) return new Decimal(0);
    const left = remaining.get(madeFor.lineId) ?? toDecimal(madeFor.remaining);
    const taken = Decimal.max(Decimal.min(toDecimal(quantity), left, rest), 0);
    remaining.set(madeFor.lineId, left.sub(taken));
    rest = rest.sub(taken);
    return taken;
  });
  const free = buckets.map((bucket, index) => ({ index, quantity: toDecimal(bucket.quantity).sub(reserved[index]!) }));
  for (const part of takeInOrder(free, rest).parts) {
    reserved[part.row.index] = reserved[part.row.index]!.add(part.quantity);
  }
  return reserved;
}
