import { type DecimalInput, toDecimal } from "@/lib/money";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

type QuantityProps = { value: DecimalInput; unit: string; className?: string };

/** 数値を目立たせ、単位は小さく添える(1,200 円/個) */
export function Quantity({ value, unit, className }: QuantityProps) {
  return (
    <span className={cn("tabular-nums", toDecimal(value).isNegative() && "text-destructive", className)}>
      {formatDecimal(value)}
      <span className="ml-1 text-xs text-muted-foreground">{unit}</span>
    </span>
  );
}
