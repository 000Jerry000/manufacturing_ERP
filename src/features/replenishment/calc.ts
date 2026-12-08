import { Decimal, type DecimalInput, sum, toDecimal } from "@/lib/money";
import type { WorkCalendar } from "@/lib/work-calendar";

/** 材料の手配の計算。在庫の動きの予定から、いつまでに、いくつ手配するかを決める */

/** 発注単位に合わせて切り上げる */
export const roundUpToLot = (quantity: Decimal, lot: DecimalInput): Decimal => {
  const unit = toDecimal(lot);
  return unit.isZero() ? quantity : quantity.div(unit).ceil().mul(unit);
};

/** これから在庫が増える(正)・減る(負)予定 */
export type StockEvent = { date: string; quantity: Decimal };

export type ReorderInput = {
  onHand: DecimalInput;
  safetyStock: DecimalInput;
  reorderPoint: DecimalInput;
  orderLot: DecimalInput;
  /** 仕入先に発注してから届くまでの稼働日数 */
  leadTimeDays: number;
  events: readonly StockEvent[];
};

export const URGENCY = {
  LATE: { label: "欠品の見込み", tone: "danger" },
  NOW: { label: "すぐに手配", tone: "warning" },
  LATER: { label: "余裕あり", tone: "info" },
} as const;

export type Urgency = keyof typeof URGENCY;

export type ReorderPlan = {
  /** 予定をすべて反映したあとの数 */
  projected: Decimal;
  /** 手配する数。届くと、見込みが発注点まで戻る */
  quantity: Decimal;
  /** 安全在庫を下回る日と、在庫がなくなる日。予定の範囲で起きなければ null */
  belowSafetyOn: string | null;
  stockoutOn: string | null;
  /** 安全在庫を保てる、最後の発注日 */
  orderBy: string;
  /** 今日発注した場合に届く日 */
  arrival: string;
  /** 発注書に書く納期 */
  dueDate: string;
  urgency: Urgency;
};

/** 手配が必要なければ null */
export function planReorder(input: ReorderInput, calendar: WorkCalendar, today: string): ReorderPlan | null {
  const safetyStock = toDecimal(input.safetyStock);
  const target = Decimal.max(toDecimal(input.reorderPoint), safetyStock);
  const projected = sum([input.onHand, ...input.events.map((event) => event.quantity)]);
  if (projected.gte(target)) return null;

  // 予定日を過ぎたものは、今日動くとみなす。同じ日は、入荷してから使う
  const events = input.events
    .map((event) => ({ ...event, date: event.date < today ? today : event.date }))
    .toSorted((a, b) => (a.date === b.date ? b.quantity.comparedTo(a.quantity) : a.date < b.date ? -1 : 1));
  let balance = toDecimal(input.onHand);
  let belowSafetyOn = balance.lt(safetyStock) ? today : null;
  let stockoutOn = null;
  for (const event of events) {
    balance = balance.add(event.quantity);
    if (balance.lt(safetyStock)) belowSafetyOn ??= event.date;
    if (balance.isNegative()) stockoutOn ??= event.date;
  }

  const arrival = calendar.shift(today, input.leadTimeDays);
  // 発注点を下回っただけで、安全在庫を保てる間は、今日発注すればよい
  const orderBy = belowSafetyOn ? calendar.shift(belowSafetyOn, -input.leadTimeDays - 1) : today;
  const wanted = belowSafetyOn ? calendar.shift(belowSafetyOn, -1) : arrival;
  return {
    projected,
    quantity: roundUpToLot(target.sub(projected), input.orderLot),
    belowSafetyOn,
    stockoutOn,
    orderBy,
    arrival,
    // 調達日数より早くは届かないため、間に合わない場合も、届く見込みの日を納期にする
    dueDate: wanted > arrival ? wanted : arrival,
    urgency: stockoutOn && stockoutOn < arrival ? "LATE" : orderBy <= today ? "NOW" : "LATER",
  };
}

/**
 * 発注点の目安 = 1 稼働日に使う数 × 調達日数 + 安全在庫。
 * 使った実績がなければ、安全在庫になる。
 */
export const recommendReorderPoint = (input: {
  used: DecimalInput;
  workingDays: number;
  leadTimeDays: number;
  safetyStock: DecimalInput;
}): Decimal =>
  input.workingDays === 0
    ? toDecimal(input.safetyStock)
    : Decimal.max(toDecimal(input.used), 0)
        .mul(input.leadTimeDays)
        .div(input.workingDays)
        .ceil()
        .add(toDecimal(input.safetyStock));
