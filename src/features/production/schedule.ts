import type { OperationStatus } from "@/generated/prisma/enums";
import { type DecimalInput, toDecimal } from "@/lib/money";
import { type WorkCalendar, datesBetween } from "@/lib/work-calendar";

/**
 * 工程の日程計算。
 * 前の工程が終わった翌稼働日に次の工程を始める、日単位の計画とする。
 * 工程の負荷が能力を超えるかどうかは、日程には反映せず画面で知らせる。
 */

export type ScheduleStep = {
  plannedMinutes: number;
  dailyCapacityMinutes: number;
  isOutsourced: boolean;
  outsourceDays: number;
};

export type StepSchedule = { plannedDays: number; plannedStart: string; plannedEnd: string };

export const stepDays = (step: ScheduleStep): number =>
  Math.max(
    1,
    step.isOutsourced ? step.outsourceDays : Math.ceil(step.plannedMinutes / step.dailyCapacityMinutes),
  );

/** 完了日から逆算する */
export function scheduleBackward(days: number[], end: string, calendar: WorkCalendar): StepSchedule[] {
  const result: StepSchedule[] = [];
  let cursor = calendar.align(end, -1);
  for (const plannedDays of days.toReversed()) {
    const plannedStart = calendar.shift(cursor, -(plannedDays - 1));
    result.unshift({ plannedDays, plannedStart, plannedEnd: cursor });
    cursor = calendar.shift(plannedStart, -1);
  }
  return result;
}

/** 開始日から順に割り付ける */
export function scheduleForward(days: number[], start: string, calendar: WorkCalendar): StepSchedule[] {
  const result: StepSchedule[] = [];
  let cursor = calendar.align(start, 1);
  for (const plannedDays of days) {
    const plannedEnd = calendar.shift(cursor, plannedDays - 1);
    result.push({ plannedDays, plannedStart: cursor, plannedEnd });
    cursor = calendar.shift(plannedEnd, 1);
  }
  return result;
}

export type ProgressStep = {
  status: OperationStatus;
  plannedDays: number;
  plannedStart: string;
  plannedEnd: string;
  goodQuantity: DecimalInput;
  defectQuantity: DecimalInput;
};

/** 工程で処理した割合(0〜1)。完了した工程は、途中で不良が出て数が減っていても 1 とする */
export function stepRatio(
  step: Pick<ProgressStep, "status" | "goodQuantity" | "defectQuantity">,
  orderQuantity: DecimalInput,
): number {
  if (step.status === "COMPLETED") return 1;
  const processed = toDecimal(step.goodQuantity).add(toDecimal(step.defectQuantity));
  return Math.min(processed.div(toDecimal(orderQuantity)).toNumber(), 1);
}

const averagePercent = (ratios: number[]) =>
  ratios.length === 0 ? 0 : Math.floor((ratios.reduce((total, ratio) => total + ratio, 0) / ratios.length) * 100);

/** 製造指示の進み具合(%)。どの工程も同じ重さで数える */
export const actualPercent = (steps: ProgressStep[], orderQuantity: DecimalInput) =>
  averagePercent(steps.map((step) => stepRatio(step, orderQuantity)));

/** 予定どおりなら、昨日までに終わっているはずの割合(%) */
export const plannedPercent = (steps: ProgressStep[], today: string, calendar: WorkCalendar) =>
  averagePercent(
    steps.map((step) => {
      if (step.plannedEnd < today) return 1;
      const elapsed = datesBetween(step.plannedStart, today).filter((date) => date < today && calendar.isWorking(date));
      return Math.min(elapsed.length / step.plannedDays, 1);
    }),
  );

/**
 * 残りの工程を今日から割り付け直した、完了の見込み日。
 * 始めた工程は残りの割合に応じた日数で終わり、始めていない工程は予定日より早くは始めないものとする。
 */
export function forecastEnd(
  steps: ProgressStep[],
  orderQuantity: DecimalInput,
  today: string,
  calendar: WorkCalendar,
): string {
  let cursor = calendar.align(today, 1);
  let end = cursor;
  for (const step of steps) {
    if (step.status === "COMPLETED") continue;
    const isStarted = step.status === "IN_PROGRESS";
    const days = isStarted
      ? Math.max(1, Math.ceil(step.plannedDays * (1 - stepRatio(step, orderQuantity))))
      : step.plannedDays;
    const start = !isStarted && step.plannedStart > cursor ? calendar.align(step.plannedStart, 1) : cursor;
    end = calendar.shift(start, days - 1);
    cursor = calendar.shift(end, 1);
  }
  return end;
}
