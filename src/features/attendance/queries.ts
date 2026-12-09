import "server-only";
import { type AttendanceTotals, dayTotals, isComplete, sumTotals } from "@/features/attendance/calc";
import type { AttendanceFilter, CorrectionListParams, DailyListParams } from "@/features/attendance/schema";
import { isEmployedOn, loadScheduleRules, scheduleInclude } from "@/features/schedules/queries";
import { type ScheduleRules, scheduledMinutes, schedulerOf } from "@/features/schedules/schedule";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { codeNameKanaFilter } from "@/lib/search-text";
import { addCalendarDays, datesBetween, monthRange } from "@/lib/work-calendar";
import { type DbClient, db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で、attendance.view を持つか、本人の勤怠であることを確認してから使うこと */

/** 出勤してからこの時間を過ぎたら、退勤の打刻を受け付けない。押し忘れは、あとから修正する */
export const MAX_SHIFT_MINUTES = 16 * 60;

export const recordInclude = {
  breaks: { orderBy: { startedAt: "asc" } },
} satisfies Prisma.AttendanceRecordInclude;

const employeeInclude = (month: string) => {
  const { from, to } = monthRange(month);
  const workDate = { gte: fromIsoDate(from), lte: fromIsoDate(to) };
  return {
    ...scheduleInclude(from, to),
    department: { select: { name: true } },
    user: { select: { id: true } },
    attendanceRecords: { where: { workDate }, include: recordInclude },
    attendanceCorrections: { where: { workDate, status: "PENDING" } },
    attendanceMonths: {
      where: { month: fromIsoDate(from) },
      include: { requestedBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
    },
  } satisfies Prisma.EmployeeInclude;
};

type EmployeeWithRecords = Prisma.EmployeeGetPayload<{ include: ReturnType<typeof employeeInclude> }>;
type Rules = ScheduleRules & { overtimeAfterMinutes: number };

const storedTotals = (sheet: EmployeeWithRecords["attendanceMonths"][number]): AttendanceTotals => ({
  ...sheet,
  workDays: sheet.workDays.toNumber(),
  leaveDays: sheet.leaveDays.toNumber(),
});

/** 1 か月分の勤怠を、日ごとの内容と集計にする */
function summarize(employee: EmployeeWithRecords, month: string, rules: Rules) {
  const { attendanceRecords, attendanceMonths, attendanceCorrections, shifts, ...person } = employee;
  const { from, to } = monthRange(month);
  const records = new Map(attendanceRecords.map((record) => [toIsoDate(record.workDate), record]));
  const corrections = new Map(attendanceCorrections.map((row) => [toIsoDate(row.workDate), row]));
  const scheduleOn = schedulerOf(rules, { ...person, shifts });
  const days = datesBetween(from, to).map((date) => {
    const record = records.get(date) ?? null;
    const schedule = scheduleOn(date);
    const isEmployed = isEmployedOn(employee, date);
    return {
      date,
      schedule,
      isEmployed,
      record,
      /** 承認を待っている修正 */
      correction: corrections.get(date) ?? null,
      totals: dayTotals(record, { date, schedule, overtimeAfterMinutes: rules.overtimeAfterMinutes }),
      // 勤務時間の決まっていない人は出勤する日も決まっていないため、記録した日だけを確認する
      isMissing: record ? !isComplete(record) : isEmployed && schedule.hours !== null,
    };
  });
  const sheet = attendanceMonths[0] ?? null;
  // 承認したあとで設定や予定が変わっても、承認した時点の集計を使う
  const totals = sheet?.status === "APPROVED" ? storedTotals(sheet) : sumTotals(days.map((day) => day.totals));
  const planned = days.filter((day) => day.isEmployed);
  return {
    employee: person,
    month,
    sheet,
    status: sheet?.status ?? ("OPEN" as const),
    days,
    totals,
    plannedMinutes: planned.reduce((total, day) => total + scheduledMinutes(day.schedule.hours), 0),
    missingDates: days.filter((day) => day.isMissing).map((day) => day.date),
    pendingCorrections: attendanceCorrections.length,
  };
}

export type MonthlyAttendance = ReturnType<typeof summarize>;

async function loadRules(tx: DbClient): Promise<Rules> {
  const { overtimeAfterMinutes } = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  return { ...(await loadScheduleRules(tx)), overtimeAfterMinutes };
}

export async function getMonthlyAttendance(
  employeeId: string,
  month: string,
  tx: Prisma.TransactionClient = db,
): Promise<MonthlyAttendance | null> {
  const employee = await tx.employee.findUnique({ where: { id: employeeId }, include: employeeInclude(month) });
  return employee && summarize(employee, month, await loadRules(tx));
}

type EmployeeFilter = { q: string; department: string };

const employeeWhere = (params: EmployeeFilter, from: string, to: string): Prisma.EmployeeWhereInput => ({
  hireDate: { lte: fromIsoDate(to) },
  AND: [{ OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(from) } }] }],
  ...(params.q && { OR: codeNameKanaFilter(params.q) }),
  ...(params.department !== "ALL" && { departmentId: params.department }),
});

/** その月に在籍した社員の勤怠を、社員番号の順に返す */
export async function listMonthlyAttendance(params: AttendanceFilter): Promise<MonthlyAttendance[]> {
  const { from, to } = monthRange(params.month);
  const [employees, rules] = await Promise.all([
    db.employee.findMany({
      where: employeeWhere(params, from, to),
      include: employeeInclude(params.month),
      orderBy: { code: "asc" },
    }),
    loadRules(db),
  ]);
  const rows = employees
    .map((employee) => summarize(employee, params.month, rules))
    .filter((row) => params.status === "ALL" || row.status === params.status);
  // 集計した値は、データベースでは並べ替えられない
  const { sort } = params;
  if (sort === "worked" || sort === "overtime") {
    const minutesOf = ({ totals }: MonthlyAttendance) =>
      sort === "worked" ? totals.workedMinutes : totals.overtimeMinutes;
    rows.sort((a, b) => minutesOf(a) - minutesOf(b));
  }
  return params.dir === "desc" ? rows.reverse() : rows;
}

/** 1 日分の勤怠。在籍している全員の予定と実績を、社員番号の順に返す */
export async function listDailyAttendance(params: DailyListParams, today = businessToday()) {
  const { date, q, department, state } = params;
  const months = await listMonthlyAttendance({ month: date.slice(0, 7), q, department, status: "ALL" });
  return months
    .map(({ employee, days, status }) => {
      const day = days.find((row) => row.date === date)!;
      // 出勤する前や、勤務している途中の人を、入力もれとして扱わない
      return { employee, monthStatus: status, ...day, isMissing: day.isMissing && date < today };
    })
    .filter((row) => row.isEmployed)
    .filter((row) => {
      switch (state) {
        case "ALL":
          return true;
        case "ATTENTION":
          return row.isMissing || row.correction !== null;
        case "WORKING":
          return !!row.record?.clockInAt && !row.record.clockOutAt;
        case "LATE":
          return row.totals.lateCount > 0;
        case "EARLY":
          return row.totals.earlyCount > 0;
        case "OVERTIME":
          return row.totals.overtimeMinutes + row.totals.holidayMinutes > 0;
        case "OFF":
          return row.totals.leaveDays + row.totals.absenceDays > 0;
      }
    });
}

export type DailyAttendanceRow = Awaited<ReturnType<typeof listDailyAttendance>>[number];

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
    include: recordInclude,
    orderBy: { workDate: "desc" },
  });

/** 打刻の欄に表示する、今日の状況 */
export async function getClockState(employeeId: string, now = new Date()) {
  const [open, today] = await Promise.all([
    findOpenRecord(db, employeeId, now),
    db.attendanceRecord.findUnique({
      where: { employeeId_workDate: { employeeId, workDate: fromIsoDate(businessToday(now)) } },
      include: recordInclude,
    }),
  ]);
  return { open, today };
}

export type ClockState = Awaited<ReturnType<typeof getClockState>>;

// ---- 修正 --------------------------------------------------

const correctionInclude = {
  employee: {
    select: { id: true, code: true, name: true, department: { select: { name: true } }, user: { select: { id: true } } },
  },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} satisfies Prisma.AttendanceCorrectionInclude;

export type CorrectionRow = Prisma.AttendanceCorrectionGetPayload<{ include: typeof correctionInclude }>;

const correctionWhere = (params: CorrectionListParams): Prisma.AttendanceCorrectionWhereInput => ({
  ...(params.status !== "ALL" && { status: params.status }),
  workDate: dateRange(params.from, params.to),
  employee: {
    ...(params.q && { OR: codeNameKanaFilter(params.q) }),
    ...(params.department !== "ALL" && { departmentId: params.department }),
  },
});

const correctionOrder = ({ sort, dir }: CorrectionListParams): Prisma.AttendanceCorrectionOrderByWithRelationInput[] => [
  { [sort]: dir },
  { id: "desc" },
];

export async function listCorrections(params: CorrectionListParams) {
  const where = correctionWhere(params);
  const [total, rows] = await Promise.all([
    db.attendanceCorrection.count({ where }),
    db.attendanceCorrection.findMany({
      where,
      include: correctionInclude,
      orderBy: correctionOrder(params),
      ...pageOf(params),
    }),
  ]);
  return { total, rows };
}

export async function listCorrectionsForExport(params: CorrectionListParams) {
  return db.attendanceCorrection.findMany({
    where: correctionWhere(params),
    include: correctionInclude,
    orderBy: correctionOrder(params),
  });
}

export async function listPendingCorrections() {
  return db.attendanceCorrection.findMany({
    where: { status: "PENDING" },
    include: correctionInclude,
    orderBy: [{ workDate: "asc" }, { employee: { code: "asc" } }],
  });
}

/** 本人の、その月の修正の申請 */
export async function listCorrectionsOf(employeeId: string, month: string) {
  const { from, to } = monthRange(month);
  return db.attendanceCorrection.findMany({
    where: { employeeId, workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
    include: correctionInclude,
    orderBy: [{ createdAt: "desc" }],
  });
}

/** 打刻もれと入力もれ。承認していない月の、昨日までの分を、日付の順に返す */
export async function listMissingDays(params: EmployeeFilter, today = businessToday()) {
  const current = today.slice(0, 7);
  const previous = addCalendarDays(`${current}-01`, -1).slice(0, 7);
  const sheets = (
    await Promise.all([previous, current].map((month) => listMonthlyAttendance({ ...params, month, status: "OPEN" })))
  ).flat();
  return sheets
    .flatMap(({ employee, days }) =>
      days
        .filter((day) => day.isMissing && day.date < today && !day.correction)
        .map((day) => ({ employee, ...day })),
    )
    .toSorted((a, b) => (a.date === b.date ? (a.employee.code < b.employee.code ? -1 : 1) : a.date < b.date ? -1 : 1));
}

export type MissingDayRow = Awaited<ReturnType<typeof listMissingDays>>[number];
