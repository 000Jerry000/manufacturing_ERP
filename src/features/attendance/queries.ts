import "server-only";
import {
  type AttendanceTotals,
  dayTotals,
  isComplete,
  sumTotals,
} from "@/features/attendance/calc";
import type { AttendanceListParams } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import type { Prisma } from "@/generated/prisma/client";
import type { LeaveRequestStatus } from "@/generated/prisma/enums";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { codeNameKanaFilter } from "@/lib/search-text";
import { type WorkCalendar, addCalendarDays, datesBetween, monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/** 呼び出し側で、attendance.view を持つか、本人の勤怠であることを確認してから使うこと */

/** 出勤してからこの時間を過ぎたら、退勤の打刻を受け付けない。押し忘れは、あとから入力して直す */
export const MAX_SHIFT_MINUTES = 16 * 60;

const employeeInclude = (month: string) => {
  const { from, to } = monthRange(month);
  return {
    department: { select: { name: true } },
    user: { select: { id: true } },
    attendanceRecords: { where: { workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } } },
    attendanceMonths: {
      where: { month: fromIsoDate(from) },
      include: { requestedBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
    },
  } satisfies Prisma.EmployeeInclude;
};

type EmployeeWithRecords = Prisma.EmployeeGetPayload<{ include: ReturnType<typeof employeeInclude> }>;

const storedTotals = (sheet: EmployeeWithRecords["attendanceMonths"][number]): AttendanceTotals => ({
  ...sheet,
  workDays: sheet.workDays.toNumber(),
  leaveDays: sheet.leaveDays.toNumber(),
});

/** 1 か月分の勤怠を、日ごとの内容と集計にする */
function summarize(employee: EmployeeWithRecords, month: string, calendar: WorkCalendar, workStartTime: string) {
  const { attendanceRecords, attendanceMonths, ...person } = employee;
  const { from, to } = monthRange(month);
  const isPartTime = employee.employmentType === "PART_TIME";
  const records = new Map(attendanceRecords.map((record) => [toIsoDate(record.workDate), record]));
  const days = datesBetween(from, to).map((date) => {
    const record = records.get(date) ?? null;
    const isWorking = calendar.isWorking(date);
    const isEmployed =
      date >= toIsoDate(employee.hireDate) &&
      (!employee.retirementDate || date <= toIsoDate(employee.retirementDate));
    return {
      date,
      isWorking,
      isEmployed,
      record,
      totals: dayTotals(record, { date, isWorking, startTime: isPartTime ? null : workStartTime }),
      // パートは出勤する日が決まっていないため、入力した日だけを確認する
      isMissing: record ? !isComplete(record) : isEmployed && isWorking && !isPartTime,
    };
  });
  const sheet = attendanceMonths[0] ?? null;
  // 承認したあとで設定やカレンダーが変わっても、承認した時点の集計を使う
  const totals = sheet?.status === "APPROVED" ? storedTotals(sheet) : sumTotals(days.map((day) => day.totals));
  return {
    employee: person,
    month,
    sheet,
    status: sheet?.status ?? ("OPEN" as const),
    days,
    totals,
    missingDates: days.filter((day) => day.isMissing).map((day) => day.date),
  };
}

export type MonthlyAttendance = ReturnType<typeof summarize>;

async function loadRules(tx: Prisma.TransactionClient) {
  const calendar = await loadCalendar(tx);
  const { workStartTime } = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  return { calendar, workStartTime };
}

export async function getMonthlyAttendance(
  employeeId: string,
  month: string,
  tx: Prisma.TransactionClient = db,
): Promise<MonthlyAttendance | null> {
  const employee = await tx.employee.findUnique({ where: { id: employeeId }, include: employeeInclude(month) });
  if (!employee) return null;
  const { calendar, workStartTime } = await loadRules(tx);
  return summarize(employee, month, calendar, workStartTime);
}

/** その月に在籍した社員の勤怠を、社員番号の順に返す */
export async function listMonthlyAttendance(params: AttendanceListParams): Promise<MonthlyAttendance[]> {
  const { from, to } = monthRange(params.month);
  const [employees, { calendar, workStartTime }] = await Promise.all([
    db.employee.findMany({
      where: {
        hireDate: { lte: fromIsoDate(to) },
        AND: [{ OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(from) } }] }],
        ...(params.q && { OR: codeNameKanaFilter(params.q) }),
        ...(params.department !== "ALL" && { departmentId: params.department }),
      },
      include: employeeInclude(params.month),
      orderBy: { code: "asc" },
    }),
    loadRules(db),
  ]);
  return employees
    .map((employee) => summarize(employee, params.month, calendar, workStartTime))
    .filter((row) => params.status === "ALL" || row.status === params.status);
}

/** 作業実績に登録した時間。勤務時間と大きく違わないかを確認するために使う */
export async function workLogMinutesByDate(employeeId: string, month: string): Promise<Map<string, number>> {
  const { from, to } = monthRange(month);
  const rows = await db.workLog.groupBy({
    by: ["workDate"],
    where: {
      employeeId,
      cancelledAt: null,
      minutes: { not: null },
      workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) },
    },
    _sum: { minutes: true },
  });
  return new Map(rows.map((row) => [toIsoDate(row.workDate), row._sum.minutes ?? 0]));
}

/** その月の休業日と出勤日の名称 */
export async function calendarNames(month: string): Promise<Map<string, string>> {
  const { from, to } = monthRange(month);
  const rows = await db.calendarDay.findMany({ where: { date: { gte: fromIsoDate(from), lte: fromIsoDate(to) } } });
  return new Map(rows.map((row) => [toIsoDate(row.date), row.name]));
}

/** 退勤していない記録。夜をまたぐ勤務のため、前日の記録も対象にする */
export const findOpenRecord = (tx: Prisma.TransactionClient, employeeId: string, now: Date) =>
  tx.attendanceRecord.findFirst({
    where: {
      employeeId,
      clockOutAt: null,
      clockInAt: { lte: now, gte: new Date(now.getTime() - MAX_SHIFT_MINUTES * 60_000) },
      workDate: { gte: fromIsoDate(addCalendarDays(businessToday(now), -1)) },
    },
    orderBy: { workDate: "desc" },
  });

/** 打刻の欄に表示する、今日の状況 */
export async function getClockState(employeeId: string, now = new Date()) {
  const [open, today] = await Promise.all([
    findOpenRecord(db, employeeId, now),
    db.attendanceRecord.findUnique({
      where: { employeeId_workDate: { employeeId, workDate: fromIsoDate(businessToday(now)) } },
    }),
  ]);
  return { open, today };
}

export type ClockState = Awaited<ReturnType<typeof getClockState>>;

const leaveInclude = {
  employee: { select: { id: true, code: true, name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
} satisfies Prisma.LeaveRequestInclude;

export type LeaveRequestRow = Prisma.LeaveRequestGetPayload<{ include: typeof leaveInclude }>;

/** 月の一部でも含む休暇の申請。開始日の順に返す */
export async function listLeaveRequests(params: {
  month: string;
  employeeId?: string;
  status?: LeaveRequestStatus;
}): Promise<LeaveRequestRow[]> {
  const { from, to } = monthRange(params.month);
  return db.leaveRequest.findMany({
    where: {
      employeeId: params.employeeId,
      status: params.status,
      startDate: { lte: fromIsoDate(to) },
      endDate: { gte: fromIsoDate(from) },
    },
    include: leaveInclude,
    orderBy: [{ startDate: "asc" }, { employee: { code: "asc" } }, { id: "asc" }],
  });
}
