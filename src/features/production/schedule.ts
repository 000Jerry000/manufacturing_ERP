import type { WorkCalendar } from "@/lib/work-calendar";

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
