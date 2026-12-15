import { z } from "zod";
import { toIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";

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

/** year 年 month 月(1〜12 の範囲外は前後の年に繰り越す)の day 日。末日や、その月にない日は月末にする */
function dayOfMonth(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return toIsoDate(new Date(Date.UTC(year, month - 1, Math.min(day, lastDay))));
}

const yearMonthOf = (isoDate: string) => [Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7))] as const;

/** isoDate までに迎えた、最後の締日 */
export function latestClosingDate(isoDate: string, closingDay: number): string {
  const [year, month] = yearMonthOf(isoDate);
  const current = dayOfMonth(year, month, closingDay);
  return current <= isoDate ? current : dayOfMonth(year, month - 1, closingDay);
}

/** isoDate 以降で、最初に迎える締日 */
export function nextClosingDate(isoDate: string, closingDay: number): string {
  const [year, month] = yearMonthOf(isoDate);
  const current = dayOfMonth(year, month, closingDay);
  return current >= isoDate ? current : dayOfMonth(year, month + 1, closingDay);
}

/** 締日に対する支払期限 */
export function paymentDueDate(closingDate: string, terms: PaymentTerms): string {
  const [year, month] = yearMonthOf(closingDate);
  return dayOfMonth(year, month + terms.paymentMonthOffset, terms.paymentDay);
}

/** その月(YYYY-MM)に支払期限が来る、締めの期間。前の締日の翌日から締日まで */
export function closingPeriodPaidIn(month: string, terms: PaymentTerms): { from: string; to: string; dueDate: string } {
  const [year, paymentMonth] = yearMonthOf(month);
  const closingMonth = paymentMonth - terms.paymentMonthOffset;
  return {
    from: addCalendarDays(dayOfMonth(year, closingMonth - 1, terms.closingDay), 1),
    to: dayOfMonth(year, closingMonth, terms.closingDay),
    dueDate: dayOfMonth(year, paymentMonth, terms.paymentDay),
  };
}
