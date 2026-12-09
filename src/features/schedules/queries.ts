import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { type ScheduleRules, scheduledMinutes, schedulerOf } from "@/features/schedules/schedule";
import type { ScheduleListParams } from "@/features/schedules/schema";
import type { Prisma } from "@/generated/prisma/client";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { codeNameKanaFilter } from "@/lib/search-text";
import { datesBetween, monthRange } from "@/lib/work-calendar";
import { type DbClient, db } from "@/server/db";

/** 一覧は、呼び出し側で attendance.view を確認してから使うこと */

export async function loadScheduleRules(tx: DbClient): Promise<ScheduleRules> {
  const calendar = await loadCalendar(tx);
  const { workStartTime, workEndTime, breakMinutes } = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  return { calendar, companyHours: { startTime: workStartTime, endTime: workEndTime, breakMinutes } };
}

/** 社員を読み込むときに、期間中の勤務予定も読み込む */
export const scheduleInclude = (from: string, to: string) =>
  ({
    workPattern: true,
    shifts: {
      where: { workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
      include: { workPattern: true },
    },
  }) satisfies Prisma.EmployeeInclude;

/** 1 人分の勤務予定。日付を渡すと、その日の予定を返す */
export async function getScheduler(tx: DbClient, employeeId: string, from: string, to = from) {
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, include: scheduleInclude(from, to) });
  return schedulerOf(await loadScheduleRules(tx), employee);
}

export const isEmployedOn = (employee: { hireDate: Date; retirementDate: Date | null }, date: string) =>
  date >= toIsoDate(employee.hireDate) && (!employee.retirementDate || date <= toIsoDate(employee.retirementDate));

/** その月に在籍している社員と、日ごとの勤務予定 */
export async function listSchedules({ month, q, department }: ScheduleListParams) {
  const { from, to } = monthRange(month);
  const period = { gte: fromIsoDate(from), lte: fromIsoDate(to) };
  const [employees, rules] = await Promise.all([
    db.employee.findMany({
      where: {
        hireDate: { lte: period.lte },
        AND: [{ OR: [{ retirementDate: null }, { retirementDate: { gte: period.gte } }] }],
        ...(q && { OR: codeNameKanaFilter(q) }),
        ...(department !== "ALL" && { departmentId: department }),
      },
      include: {
        ...scheduleInclude(from, to),
        department: { select: { name: true } },
        attendanceRecords: {
          where: { workDate: period, type: { in: ["PAID_LEAVE", "HALF_LEAVE", "SPECIAL_LEAVE"] } },
          select: { workDate: true, type: true },
        },
      },
      orderBy: [{ department: { sortOrder: "asc" } }, { code: "asc" }],
    }),
    loadScheduleRules(db),
  ]);
  const dates = datesBetween(from, to);
  const rows = employees.map(({ attendanceRecords, shifts, ...employee }) => {
    const scheduleOn = schedulerOf(rules, { ...employee, shifts });
    const leaves = new Map(attendanceRecords.map((row) => [toIsoDate(row.workDate), row.type]));
    const days = dates.map((date) => ({
      date,
      isEmployed: isEmployedOn(employee, date),
      leave: leaves.get(date) ?? null,
      ...scheduleOn(date),
    }));
    const planned = days.filter((day) => day.isEmployed && day.hours);
    return {
      ...employee,
      days,
      plannedDays: planned.length,
      plannedMinutes: planned.reduce((total, day) => total + scheduledMinutes(day.hours), 0),
    };
  });
  return { rows, dates, calendar: rules.calendar };
}

export type ScheduleRow = Awaited<ReturnType<typeof listSchedules>>["rows"][number];

export async function listScheduleDaysForExport(params: ScheduleListParams) {
  const { rows } = await listSchedules(params);
  return rows.flatMap(({ days, ...employee }) =>
    days.filter((day) => day.isEmployed).map((day) => ({ employee, day })),
  );
}

export type ScheduleDayRow = Awaited<ReturnType<typeof listScheduleDaysForExport>>[number];

export async function listWorkPatterns() {
  return db.workPattern.findMany({
    include: { _count: { select: { employees: { where: { retirementDate: null } }, shifts: true } } },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}

export type WorkPatternRow = Awaited<ReturnType<typeof listWorkPatterns>>[number];

/** 選べる勤務パターン。currentId は、使用停止にしたあとも残せる */
export async function listPatternOptions(currentId?: string | null) {
  return db.workPattern.findMany({
    where: { OR: [{ isActive: true }, ...(currentId ? [{ id: currentId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}
