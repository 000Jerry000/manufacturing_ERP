import { varianceRate } from "@/features/costs/queries";
import { formatYen } from "@/lib/format";
import { type Decimal, formatPercent, percentOf } from "@/lib/money";
import { cn } from "@/lib/utils";

/** 見込みとの差。実際のほうが多い(不利な)場合は赤字にする */
export function Variance({ planned, actual, withRate = false }: { planned: Decimal; actual: Decimal; withRate?: boolean }) {
  const difference = actual.sub(planned);
  return (
    <span className={cn("tabular-nums", difference.gt(0) && "text-destructive")}>
      {difference.gt(0) && "+"}
      {formatYen(difference)}
      {withRate && <span className="ml-1.5 text-xs">({varianceRate(planned, actual)})</span>}
    </span>
  );
}

/** 粗利と粗利率。赤字の製造は赤字で、標準販売単価による見積りは「*」を付けて示す */
export function Profit({ sales, profit, isEstimate }: { sales: Decimal; profit: Decimal; isEstimate: boolean }) {
  return (
    <span className={cn("tabular-nums", profit.lt(0) && "text-destructive")}>
      {isEstimate && "*"}
      {formatYen(profit)}
      <span className="ml-1.5 text-xs">({formatPercent(percentOf(profit, sales))})</span>
    </span>
  );
}
