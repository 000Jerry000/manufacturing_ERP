import type { EmploymentType } from "@/generated/prisma/enums";
import { toIsoDate } from "@/lib/format";
import { type WorkCalendar, timeOn } from "@/lib/work-calendar";

/**
 * 社員ごとの勤務予定。勤怠の集計・作業の時間外・休暇の日数で、同じ予定を使う。
 * 日ごとに登録した予定 → 稼働日カレンダーと、いつもの勤務 → 会社の所定の勤務時間の順に決める。
 */

const MINUTE = 60_000;

export type WorkHours = { startTime: string; endTime: string; breakMinutes: number };

type Pattern = WorkHours & { name: string };

export type DaySchedule = {
  /** 勤務する日 */
  isWorking: boolean;
  /** 所定の勤務時間。休みの日と、勤務時間の決まっていない人では null */
  hours: WorkHours | null;
  /** 勤務パターンの名前。会社の所定の勤務時間を使う日と、休みの日では空文字 */
  patternName: string;
  /** 日ごとに登録した予定 */
  isShift: boolean;
  notes: string;
};

export type ScheduleRules = { calendar: WorkCalendar; companyHours: WorkHours };

export type ScheduledPerson = {
  employmentType: EmploymentType;
  workPattern: Pattern | null;
  /** 対象の期間に登録した予定 */
  shifts: { workDate: Date; notes: string; workPattern: Pattern | null }[];
};

/** 始業と終業の時刻。終業が始業以前の時刻なら、翌日まで続く勤務とする */
export const periodOf = (date: string, { startTime, endTime }: WorkHours) => ({
  start: timeOn(date, startTime),
  end: timeOn(date, endTime, endTime <= startTime),
});

/** 休憩を除いた所定の勤務時間(分)。日付によらないため、基準の日は何でもよい */
export function scheduledMinutes(hours: WorkHours | null): number {
  if (!hours) return 0;
  const { start, end } = periodOf("2000-01-01", hours);
  return Math.max(0, (end.getTime() - start.getTime()) / MINUTE - hours.breakMinutes);
}

const hoursOf = ({ startTime, endTime, breakMinutes }: WorkHours): WorkHours => ({ startTime, endTime, breakMinutes });

export function schedulerOf({ calendar, companyHours }: ScheduleRules, person: ScheduledPerson) {
  const shifts = new Map(person.shifts.map((row) => [toIsoDate(row.workDate), row]));
  const { workPattern, employmentType } = person;
  // パートは働く時間が人によって違うため、勤務パターンを決めるまでは、決まった時間がないものとする
  const usual = workPattern ?? (employmentType === "PART_TIME" ? null : companyHours);
  return (date: string): DaySchedule => {
    const shift = shifts.get(date);
    const isWorking = shift ? shift.workPattern !== null : calendar.isWorking(date);
    const hours = !isWorking ? null : shift?.workPattern ?? usual;
    return {
      isWorking,
      hours: hours && hoursOf(hours),
      patternName: isWorking ? ((shift ? shift.workPattern : workPattern)?.name ?? "") : "",
      isShift: shift !== undefined,
      notes: shift?.notes ?? "",
    };
  };
}

/** 作業した時間のうち、所定の勤務時間の外だった分。勤務時間の決まっていない人では 0 とする */
export function minutesOutsideHours(
  date: string,
  schedule: Pick<DaySchedule, "isWorking" | "hours">,
  work: { startedAt: Date; endedAt: Date; minutes: number },
): number {
  if (!schedule.isWorking) return work.minutes;
  if (!schedule.hours) return 0;
  const { start, end } = periodOf(date, schedule.hours);
  const [from, to] = [work.startedAt.getTime(), work.endedAt.getTime()];
  const inside = Math.max(0, Math.min(to, end.getTime()) - Math.max(from, start.getTime()));
  return Math.min(work.minutes, Math.round((to - from - inside) / MINUTE));
}

/** 「8:30〜17:30」。翌日まで続く勤務は「22:00〜翌6:00」 */
export const hoursText = ({ startTime, endTime }: WorkHours) => {
  const short = (time: string) => time.replace(/^0/, "");
  return `${short(startTime)}〜${endTime <= startTime ? "翌" : ""}${short(endTime)}`;
};
