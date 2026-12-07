import { TableCell, TableRow } from "@/components/ui/table";
import { formatYen } from "@/lib/format";
import { type Decimal, type TaxSummary, taxRateLabel } from "@/lib/money";

type DocumentTotalsProps = {
  tax: TaxSummary;
  /** 明細の値引額の合計。0 なら表示しない */
  discount?: Decimal;
  colSpan: number;
};

/** 明細表の下に置く、小計・消費税・合計の行 */
export function DocumentTotals({ tax, discount, colSpan }: DocumentTotalsProps) {
  const row = (label: string, value: string, bold = false) => (
    <TableRow key={label} className="hover:bg-transparent">
      <TableCell colSpan={colSpan - 1} className="py-1.5 text-right font-normal text-muted-foreground">
        {label}
      </TableCell>
      <TableCell className={`py-1.5 text-right tabular-nums ${bold ? "font-bold" : "font-normal"}`}>
        {value}
      </TableCell>
    </TableRow>
  );
  return (
    <>
      {discount?.gt(0) && (
        <>
          {row("値引前の金額", formatYen(tax.subtotal.add(discount)))}
          {row("値引", formatYen(discount.neg()))}
        </>
      )}
      {row("小計(税抜)", formatYen(tax.subtotal))}
      {tax.taxes
        .filter((item) => item.taxRate > 0)
        .map((item) =>
          row(
            `消費税 ${taxRateLabel(item.taxRate)}(対象 ${formatYen(item.taxableAmount)})`,
            formatYen(item.taxAmount),
          ),
        )}
      {row("合計(税込)", formatYen(tax.totalAmount), true)}
    </>
  );
}
