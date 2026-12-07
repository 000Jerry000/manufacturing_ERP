import { formatDecimal } from "@/lib/format";
import { type DecimalInput, toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";

type ProgressBarProps = {
  value: DecimalInput;
  max: DecimalInput;
  label: string;
  /** 棒に添える文字。省くと「値 / 最大」になる */
  text?: string;
  /** 能力を超えた工程など、注意が必要な値 */
  alert?: boolean;
};

/** 数量の進み具合。棒だけに頼らず、数値も添える */
export function ProgressBar({ value, max, label, text, alert = false }: ProgressBarProps) {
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
        <span
          className={cn("block h-full rounded-full", alert ? "bg-destructive" : "bg-primary")}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className={cn("text-xs tabular-nums", alert ? "font-bold text-destructive" : "text-muted-foreground")}>
        {text ?? `${formatDecimal(value)} / ${formatDecimal(max)}`}
      </span>
    </span>
  );
}
