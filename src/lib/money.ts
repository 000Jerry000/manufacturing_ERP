import type { TaxRounding } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/browser";

/**
 * 金額と消費税の計算。画面の入力中の合計とサーバーの確定値で、同じ関数を使う。
 * number 型は誤差が出るため使わない。
 */
export const Decimal = Prisma.Decimal;
export type Decimal = InstanceType<typeof Prisma.Decimal>;
export type DecimalInput = string | number | { toString(): string };

export const toDecimal = (value: DecimalInput): Decimal => new Decimal(value.toString());

export const sum = (values: DecimalInput[]): Decimal =>
  values.reduce<Decimal>((total, value) => total.add(toDecimal(value)), new Decimal(0));

/** 明細の金額 = 数量 × 単価(円未満切り捨て) */
export const lineAmount = (quantity: DecimalInput, unitPrice: DecimalInput): Decimal =>
  toDecimal(quantity).mul(toDecimal(unitPrice)).toDecimalPlaces(0, Decimal.ROUND_DOWN);

/** 販売の明細が持つ、単価と値引率(%) */
export type SalesPrice = { unitPrice: DecimalInput; discountRate: DecimalInput };

/** 見積から請求までの明細の金額 = 数量 × 単価 ×(100 − 値引率)%(円未満切り捨て) */
export const salesAmount = (quantity: DecimalInput, { unitPrice, discountRate }: SalesPrice): Decimal =>
  toDecimal(quantity)
    .mul(toDecimal(unitPrice))
    .mul(new Decimal(100).sub(toDecimal(discountRate)))
    .div(100)
    .toDecimalPlaces(0, Decimal.ROUND_DOWN);

/** 明細の値引額の合計。値引がなければ 0 */
export const discountTotal = (lines: (SalesPrice & { quantity: DecimalInput; amount: DecimalInput })[]): Decimal =>
  sum(
    lines
      .filter((line) => !toDecimal(line.discountRate).isZero())
      .map((line) => lineAmount(line.quantity, line.unitPrice).sub(toDecimal(line.amount))),
  );

export const hasDiscount = (lines: { discountRate: DecimalInput }[]): boolean =>
  lines.some((line) => !toDecimal(line.discountRate).isZero());

/** 値引のない行は空欄にする */
export const discountLabel = ({ discountRate }: { discountRate: DecimalInput }): string =>
  toDecimal(discountRate).isZero() ? "" : `${toDecimal(discountRate)}%`;

export const TAX_RATES = [10, 8, 0] as const;
export type TaxRate = (typeof TAX_RATES)[number];

export const taxRateLabel = (rate: number) =>
  rate === 0 ? "対象外" : rate === 8 ? "8%(軽減)" : `${rate}%`;

export const TAX_RATE_OPTIONS = TAX_RATES.map((rate) => ({ value: String(rate), label: taxRateLabel(rate) }));

/** 赤伝(マイナスの金額)でも元の伝票と同じ大きさになるよう、0 を基準に丸める */
const ROUNDING_MODES = {
  FLOOR: Decimal.ROUND_DOWN,
  ROUND: Decimal.ROUND_HALF_UP,
  CEIL: Decimal.ROUND_UP,
} as const satisfies Record<TaxRounding, number>;

export type TaxSummary = {
  subtotal: Decimal;
  /** 税率ごとの対象額と消費税額(税率の高い順) */
  taxes: { taxRate: number; taxableAmount: Decimal; taxAmount: Decimal }[];
  taxAmount: Decimal;
  totalAmount: Decimal;
};

/** 適格請求書の要件に合わせ、消費税の端数処理は 1 つの伝票につき税率ごとに 1 回だけ行う */
export function summarizeTax(
  lines: { amount: DecimalInput; taxRate: number }[],
  rounding: TaxRounding,
): TaxSummary {
  const rates = [...new Set(lines.map((line) => line.taxRate))].toSorted((a, b) => b - a);
  const taxes = rates.map((taxRate) => {
    const taxableAmount = sum(
      lines.filter((line) => line.taxRate === taxRate).map((line) => line.amount),
    );
    return {
      taxRate,
      taxableAmount,
      taxAmount: taxableAmount.mul(taxRate).div(100).toDecimalPlaces(0, ROUNDING_MODES[rounding]),
    };
  });
  const subtotal = sum(taxes.map((tax) => tax.taxableAmount));
  const taxAmount = sum(taxes.map((tax) => tax.taxAmount));
  return { subtotal, taxes, taxAmount, totalAmount: subtotal.add(taxAmount) };
}

/** 割合(%)。分母が 0 のときは計算できないので null */
export const percentOf = (part: DecimalInput, total: DecimalInput): Decimal | null =>
  toDecimal(total).isZero() ? null : toDecimal(part).mul(100).div(toDecimal(total));

export const formatPercent = (rate: Decimal | null): string => (rate ? `${rate.toDecimalPlaces(1).toFixed(1)}%` : "–");

/** 粗利と粗利率。売上が 0 の場合、率は求められない */
export function marginOf(sales: DecimalInput, cost: DecimalInput) {
  const profit = toDecimal(sales).sub(toDecimal(cost));
  return { profit, rate: formatPercent(percentOf(profit, sales)) };
}
