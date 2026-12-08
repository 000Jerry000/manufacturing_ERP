import "server-only";
import { leaveBalance, leaveObligation, nextStatutoryGrant } from "@/features/attendance/leave-balance";
import type { LeaveBalanceListParams, LeaveListParams } from "@/features/attendance/schema";
import { loadScheduleRules } from "@/features/schedules/queries";
import { type ScheduleRules, schedulerOf } from "@/features/schedules/schedule";
import type { Prisma } from "@/generated/prisma/client";
import type { LeaveRequestStatus } from "@/generated/prisma/enums";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { codeNameKanaFilter } from "@/lib/search-text";
import { addCalendarDays, datesBetween, monthRange } from "@/lib/work-calendar";
import { type DbClient, db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で、attendance.view を持つか、本人の休暇であることを確認してから使うこと */

const leaveInclude = {
  employee: {
    select: { id: true, code: true, name: true, department: { select: { name: true } }, user: { select: { id: true } } },
  },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  cancelledBy: { select: { name: true } },
} satisfies Prisma.LeaveRequestInclude;

export type LeaveRequestRow = Prisma.LeaveRequestGetPayload<{ include: typeof leaveInclude }>;

/** 月の一部でも含む休暇の申請。開始日の順に返す */
export async function listLeaveRequestsIn(params: {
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

const leaveWhere = (params: LeaveListParams): Prisma.LeaveRequestWhereInput => ({
  ...(params.status !== "ALL" && { status: params.status }),
  ...(params.type !== "ALL" && { type: params.type }),
  // 期間の一部でも含む申請
  ...(params.to && { startDate: { lte: fromIsoDate(params.to) } }),
  ...(params.from && { endDate: { gte: fromIsoDate(params.from) } }),
  employee: {
    ...(params.q && { OR: codeNameKanaFilter(params.q) }),
    ...(params.department !== "ALL" && { departmentId: params.department }),
  },
});

const leaveOrder = ({ sort, dir }: LeaveListParams): Prisma.LeaveRequestOrderByWithRelationInput[] => [
  { [sort]: dir },
  { id: "desc" },
];

export async function listLeaveRequests(params: LeaveListParams) {
  const where = leaveWhere(params);
  const [total, pending, rows] = await Promise.all([
    db.leaveRequest.count({ where }),
    db.leaveRequest.count({ where: { status: "PENDING" } }),
    db.leaveRequest.findMany({ where, include: leaveInclude, orderBy: leaveOrder(params), ...pageOf(params) }),
  ]);
  return { total, pending, rows };
}

export async function listLeaveRequestsForExport(params: LeaveListParams) {
  return db.leaveRequest.findMany({ where: leaveWhere(params), include: leaveInclude, orderBy: leaveOrder(params) });
}

// ---- 残日数 ------------------------------------------------

const PAID_TYPES = ["PAID_LEAVE", "HALF_LEAVE"] as const;

const accountInclude = {
  workPattern: true,
  department: { select: { id: true, name: true } },
  leaveGrants: { orderBy: { grantedOn: "asc" }, include: { createdBy: { select: { name: true } } } },
  attendanceRecords: {
    where: { type: { in: [...PAID_TYPES] } },
    select: { workDate: true, type: true },
    orderBy: { workDate: "asc" },
  },
  leaveRequests: { where: { status: "PENDING", type: { in: [...PAID_TYPES] } } },
} satisfies Prisma.EmployeeInclude;

type AccountEmployee = Prisma.EmployeeGetPayload<{ include: typeof accountInclude }>;
type Use = { date: string; days: number };

const weightOf = (type: string) => (type === "HALF_LEAVE" ? 0.5 : 1);

/** 付与・取得・申請中の日数から、残りを求める */
function accountOf(
  employee: AccountEmployee,
  shifts: Parameters<typeof schedulerOf>[1]["shifts"],
  rules: ScheduleRules,
  today: string,
  options: { exceptId?: string; uses?: Use[] } = {},
) {
  const { leaveGrants, attendanceRecords, leaveRequests, ...person } = employee;
  const scheduleOn = schedulerOf(rules, { ...employee, shifts });
  const taken = attendanceRecords.map((row) => ({ date: toIsoDate(row.workDate), days: weightOf(row.type) }));
  const requested = leaveRequests
    .filter((row) => row.id !== options.exceptId)
    .flatMap((row) =>
      datesBetween(toIsoDate(row.startDate), toIsoDate(row.endDate))
        .filter((date) => scheduleOn(date).isWorking)
        .map((date) => ({ date, days: weightOf(row.type) })),
    );
  const grants = leaveGrants.map((row) => ({
    id: row.id,
    grantedOn: toIsoDate(row.grantedOn),
    expiresOn: toIsoDate(row.expiresOn),
    days: row.days.toNumber(),
    notes: row.notes,
    createdBy: row.createdBy?.name ?? "システム",
  }));
  const uses = [...taken, ...requested, ...(options.uses ?? [])];
  const hireDate = toIsoDate(employee.hireDate);
  const sum = (rows: Use[]) => rows.reduce((total, row) => total + row.days, 0);
  return {
    employee: person,
    grants,
    taken,
    balance: leaveBalance(grants, uses, today),
    /** 申請中の日数と、承認されてこれから取る日数 */
    requestedDays: sum(requested),
    plannedDays: sum(taken.filter((row) => row.date > today)),
    obligation: leaveObligation(grants, taken, today),
    // 週の勤務日数が少ない人の日数は人によって違うため、自動では決めない
    next: employee.employmentType === "PART_TIME" ? null : nextStatutoryGrant(hireDate, today),
  };
}

export type LeaveAccount = ReturnType<typeof accountOf>;

const pendingPeriod = (employees: AccountEmployee[]) => {
  const requests = employees.flatMap((row) => row.leaveRequests);
  const times = requests.flatMap((row) => [row.startDate.getTime(), row.endDate.getTime()]);
  return times.length > 0 ? { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times)) } : null;
};

async function loadAccounts(tx: DbClient, where: Prisma.EmployeeWhereInput) {
  const employees = await tx.employee.findMany({ where, include: accountInclude, orderBy: { code: "asc" } });
  const period = pendingPeriod(employees);
  const shifts = period
    ? await tx.employeeShift.findMany({
        where: { employeeId: { in: employees.map((row) => row.id) }, workDate: period },
        include: { workPattern: true },
      })
    : [];
  return { employees, shifts: Map.groupBy(shifts, (row) => row.employeeId), rules: await loadScheduleRules(tx) };
}

export async function getLeaveAccount(
  tx: DbClient,
  employeeId: string,
  options: { exceptId?: string; uses?: Use[]; today?: string } = {},
): Promise<LeaveAccount> {
  const { employees, shifts, rules } = await loadAccounts(tx, { id: employeeId });
  const employee = employees[0]!;
  return accountOf(employee, shifts.get(employee.id) ?? [], rules, options.today ?? businessToday(), options);
}

export async function findLeaveAccount(employeeId: string) {
  return getLeaveAccount(db, employeeId);
}

/** 社員が見つからなければ null */
export async function findLeaveAccountByRoute(employeeId: string) {
  const exists = await db.employee.count({ where: { id: employeeId } });
  return exists > 0 ? findLeaveAccount(employeeId) : null;
}

/** 在籍している社員の残日数を、社員番号の順に返す */
export async function listLeaveAccounts({ q, department, state }: LeaveBalanceListParams, today = businessToday()) {
  const { employees, shifts, rules } = await loadAccounts(db, {
    hireDate: { lte: fromIsoDate(today) },
    AND: [{ OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(today) } }] }],
    ...(q && { OR: codeNameKanaFilter(q) }),
    ...(department !== "ALL" && { departmentId: department }),
  });
  return employees
    .map((employee) => accountOf(employee, shifts.get(employee.id) ?? [], rules, today))
    .filter(
      (row) =>
        state === "ALL" ||
        (state === "OBLIGATION" ? (row.obligation?.rest ?? 0) > 0 : row.balance.remaining === 0),
    );
}

/** 年次有給休暇管理簿。付与と取得を、日付の順に 1 行ずつ並べ、その時点の残りを示す */
export function leaveLedger(account: LeaveAccount) {
  const events = [
    ...account.grants.map((row) => ({ date: row.grantedOn, kind: "GRANT" as const, days: row.days, notes: row.notes })),
    ...account.balance.grants
      .filter((row) => row.isExpired && row.remaining > 0)
      .map((row) => ({ date: addCalendarDays(row.expiresOn, 1), kind: "EXPIRE" as const, days: -row.remaining, notes: "" })),
    ...account.taken.map((row) => ({ date: row.date, kind: "USE" as const, days: -row.days, notes: "" })),
  ].toSorted((a, b) => (a.date === b.date ? b.days - a.days : a.date < b.date ? -1 : 1));
  let balance = 0;
  return events.map((row, index) => ({ ...row, id: `${row.date}-${row.kind}-${index}`, balance: (balance += row.days) }));
}

export type LeaveLedgerRow = ReturnType<typeof leaveLedger>[number];

