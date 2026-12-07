import { formatDecimal } from "@/lib/format";
import { type DecimalInput, toDecimal } from "@/lib/money";

type ProgressBarProps = { value: DecimalInput; max: DecimalInput; label: string };

/** 数量の進み具合。棒だけに頼らず、数値も添える */
export function ProgressBar({ value, max, label }: ProgressBarProps) {
  const total = toDecimal(max);
  const percent = total.isZero() ? 0 : Math.min(toDecimal(value).mul(100).div(total).floor().toNumber(), 100);
  return (
    <span className="inline-flex items-center gap-2">
      <span
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
      >
        <span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {formatDecimal(value)} / {formatDecimal(max)}
      </span>
    </span>
  );
}
