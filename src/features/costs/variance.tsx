import { varianceRate } from "@/features/costs/queries";
import { formatYen } from "@/lib/format";
import type { Decimal } from "@/lib/money";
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
