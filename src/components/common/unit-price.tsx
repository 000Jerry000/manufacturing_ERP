import { formatDecimal } from "@/lib/format";
import { type SalesPrice, discountLabel } from "@/lib/money";

/** 販売の明細の単価。値引があれば、率を下に添える */
export function UnitPrice({ line }: { line: SalesPrice }) {
  const discount = discountLabel(line);
  return (
    <>
      {formatDecimal(line.unitPrice)}
      {discount && <span className="block text-xs text-muted-foreground">値引 {discount}</span>}
    </>
  );
}
