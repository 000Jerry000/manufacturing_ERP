import type { TableTotal } from "@/components/common/data-table";
import { formatYen } from "@/lib/format";
import { type Decimal, type TaxSummary, taxRateLabel } from "@/lib/money";

/** 明細表の下に置く、小計・消費税・合計。明細の値引がなければ、値引の行は出さない */
export function documentTotals(tax: TaxSummary, discount?: Decimal): TableTotal[] {
  return [
    ...(discount?.gt(0)
      ? [
          { label: "値引前の金額", value: formatYen(tax.subtotal.add(discount)) },
          { label: "値引", value: formatYen(discount.neg()) },
        ]
      : []),
    { label: "小計(税抜)", value: formatYen(tax.subtotal) },
    ...tax.taxes
      .filter((item) => item.taxRate > 0)
      .map((item) => ({
        label: `消費税 ${taxRateLabel(item.taxRate)}(対象 ${formatYen(item.taxableAmount)})`,
        value: formatYen(item.taxAmount),
      })),
    { label: "合計(税込)", value: formatYen(tax.totalAmount), isStrong: true },
  ];
}
