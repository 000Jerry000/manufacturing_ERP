import { z } from "zod";

/** 末日は 31 で表す(DB の CHECK 制約と合わせる) */
export const END_OF_MONTH = 31;

const DAY_VALUES = [5, 10, 15, 20, 25, END_OF_MONTH];

const dayLabel = (day: number) => (day === END_OF_MONTH ? "末日" : `${day}日`);
const monthLabel = (offset: number) => ["当月", "翌月", "翌々月"][offset] ?? `${offset}か月後`;

export const DAY_OPTIONS = DAY_VALUES.map((day) => ({ value: String(day), label: dayLabel(day) }));
export const PAYMENT_MONTH_OPTIONS = [0, 1, 2, 3].map((offset) => ({
  value: String(offset),
  label: monthLabel(offset),
}));

const choice = (options: { value: string }[], label: string) =>
  z
    .string()
    .refine((value) => options.some((option) => option.value === value), `${label}を選択してください`)
    .transform(Number);

export const paymentTermsFields = {
  closingDay: choice(DAY_OPTIONS, "締日"),
  paymentMonthOffset: choice(PAYMENT_MONTH_OPTIONS, "支払月"),
  paymentDay: choice(DAY_OPTIONS, "支払日"),
};

type PaymentTerms = { closingDay: number; paymentMonthOffset: number; paymentDay: number };

/** 当月払いなのに、締日より前に支払日が来る組み合わせは成り立たない */
export function isPaymentAfterClosing(terms: PaymentTerms): boolean {
  return terms.paymentMonthOffset > 0 || terms.paymentDay > terms.closingDay;
}

export const PAYMENT_ORDER_MESSAGE = "当月払いの場合は、締日より後の日を選択してください";

/** 例: 20日締め 翌月末日払い */
export function formatPaymentTerms(terms: PaymentTerms): string {
  return `${dayLabel(terms.closingDay)}締め ${monthLabel(terms.paymentMonthOffset)}${dayLabel(terms.paymentDay)}払い`;
}
