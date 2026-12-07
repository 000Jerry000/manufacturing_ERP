import { type ProgressStep, forecastEnd } from "@/features/production/schedule";
import type { ProductionOrderStatus } from "@/generated/prisma/enums";
import { toIsoDate } from "@/lib/format";
import type { DecimalInput } from "@/lib/money";
import type { WorkCalendar } from "@/lib/work-calendar";

type Operation = Omit<ProgressStep, "plannedStart" | "plannedEnd"> & {
  plannedStart: Date;
  plannedEnd: Date;
  process: { name: string };
};

type DelayTarget = {
  status: ProductionOrderStatus;
  quantity: DecimalInput;
  dueDate: Date;
  plannedStart: Date;
  operations: Operation[];
};

export type Delay = {
  /** LATE は必要日を過ぎたもの、EXPECTED は間に合わない見込みのもの */
  level: "LATE" | "EXPECTED" | null;
  /** 完了の見込み日 */
  forecast: string;
  /** 必要日から見込み日までの日数。間に合うなら 0 */
  days: number;
  cause: string;
};

export const toSteps = (operations: Operation[]): ProgressStep[] =>
  operations.map((row) => ({
    ...row,
    plannedStart: toIsoDate(row.plannedStart),
    plannedEnd: toIsoDate(row.plannedEnd),
  }));

const DAY = 24 * 60 * 60 * 1000;

/** 完成前の計画と製造指示が、必要日に間に合うか。完成と取消では呼び出さない */
export function assessDelay(order: DelayTarget, today: string, calendar: WorkCalendar): Delay {
  const steps = toSteps(order.operations);
  const dueDate = toIsoDate(order.dueDate);
  const forecast = forecastEnd(steps, order.quantity, today, calendar);
  const level = dueDate < today ? "LATE" : forecast > dueDate ? "EXPECTED" : null;
  return {
    level,
    forecast,
    days: level ? Math.round((Date.parse(forecast) - Date.parse(dueDate)) / DAY) : 0,
    cause: level ? causeOf(order, steps, today) : "",
  };
}

/** 遅れの原因として、いま止まっているところを示す */
function causeOf(order: DelayTarget, steps: ProgressStep[], today: string): string {
  if (order.status === "INSPECTION") return "最終検査と承認を待っています";
  if (order.status === "PLANNED") {
    return toIsoDate(order.plannedStart) < today
      ? "開始予定日を過ぎても、製造指示を発行していません"
      : "計画した日程が、必要日に間に合いません";
  }
  const index = steps.findIndex((step) => step.status !== "COMPLETED");
  const current = order.operations[index];
  if (!current) return "";
  if (toIsoDate(current.plannedEnd) < today) return `「${current.process.name}」が、予定の日までに終わっていません`;
  if (current.status === "PENDING" && toIsoDate(current.plannedStart) < today) {
    return `「${current.process.name}」を、予定の日に始めていません`;
  }
  return `「${current.process.name}」以降の工程が、必要日に間に合いません`;
}
