import { toIsoDate } from "@/lib/format";
import { type DecimalInput, sum, toDecimal } from "@/lib/money";

/** 受注の出荷や、発注の入荷の進み具合 */
type LineProgress = { dueDate: Date; quantity: DecimalInput; done: DecimalInput };

export const isLineOpen = ({ quantity, done }: Omit<LineProgress, "dueDate">) =>
  toDecimal(done).lt(toDecimal(quantity));

/** 終わっていない行のうち、最も早い納期 */
export function nextDueDateOf(lines: LineProgress[]): Date | null {
  const open = lines.filter(isLineOpen);
  return open.map((line) => line.dueDate).toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

export const isOverdue = (dueDate: Date | null, today: string) => !!dueDate && toIsoDate(dueDate) < today;

/** 進み具合(%)。単位の違う行が混ざるため、行ごとの割合を平均する */
export function progressPercent(lines: Omit<LineProgress, "dueDate">[]): number {
  if (lines.length === 0) return 0;
  const ratios = lines.map((line) => toDecimal(line.done).div(toDecimal(line.quantity)));
  return sum(ratios).mul(100).div(lines.length).floor().toNumber();
}
