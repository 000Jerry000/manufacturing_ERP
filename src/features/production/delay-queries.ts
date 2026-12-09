import "server-only";
import { assessDelay } from "@/features/production/delay";
import { type ProductionOrderRow, listOpenProductionOrders } from "@/features/production/queries";
import { toIsoDate } from "@/lib/format";
import type { WorkCalendar } from "@/lib/work-calendar";

/** 必要日を過ぎたものと、間に合わない見込みのもの。遅れの大きい順に並べる */
export function delaysOf(orders: ProductionOrderRow[], today: string, calendar: WorkCalendar) {
  return orders
    .map((order) => ({ ...order, delay: assessDelay(order, today, calendar) }))
    .filter((order) => order.delay.level)
    .toSorted(
      (a, b) =>
        Number(b.delay.level === "LATE") - Number(a.delay.level === "LATE") ||
        b.delay.days - a.delay.days ||
        toIsoDate(a.dueDate).localeCompare(toIsoDate(b.dueDate)) ||
        a.number.localeCompare(b.number),
    );
}

export type DelayedOrder = ReturnType<typeof delaysOf>[number];

/** 呼び出し側で productionOrders.view か productionPlans.view を確認してから使うこと */
export async function listDelays(today: string, calendar: WorkCalendar, department?: string) {
  return delaysOf(await listOpenProductionOrders(department), today, calendar);
}
