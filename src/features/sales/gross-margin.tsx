import { formatYen } from "@/lib/format";
import { type DecimalInput, marginOf, toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";

/** 粗利と粗利率。返品や値引だけの行では、率に意味がないので出さない */
export function GrossMargin({ amount, cost }: { amount: DecimalInput; cost: DecimalInput }) {
  const { profit, rate } = marginOf(amount, cost);
  const hasRate = toDecimal(amount).gt(0);
  return (
    <span className={cn("whitespace-nowrap tabular-nums", hasRate && profit.isNegative() && "text-destructive")}>
      {formatYen(profit)}
      {hasRate && ` (${rate})`}
    </span>
  );
}
