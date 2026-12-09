import "server-only";
import { type WorkTimeIssue, reconcileDay } from "@/features/attendance/calc";
import type { AttendanceType } from "@/generated/prisma/enums";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 工数(作業の実績)と勤怠の照合。社員と日ごとに、勤務時間と工数を並べ、食い違いを知らせる。
 * 勤務時間から工数を引いた残りは、段取り替えの待ちや清掃、打ち合わせなどの間接時間になる。
 */

type Client = Pick<typeof db, "$queryRaw" | "attendanceRecord" | "employee">;

type LogDay = {
  employee_id: string;
  work_date: Date;
  minutes: number;
  count: number;
  first: Date | null;
  last: Date | null;
};

export type WorkTimeDay = {
  employeeId: string;
  date: string;
  type: AttendanceType | null;
  clockInAt: Date | null;
  clockOutAt: Date | null;
  /** 勤務時間(分)。出勤と退勤がそろっていない日は null */
  attendedMinutes: number | null;
  workMinutes: number;
  logCount: number;
  issues: WorkTimeIssue[];
};

export async function getWorkTimeReconciliation(month: string, client: Client = db, today = businessToday()) {
  const { from, to } = monthRange(month);
  const logs = await client.$queryRaw<LogDay[]>`
    SELECT employee_id, work_date, COALESCE(SUM(minutes), 0)::int AS minutes, COUNT(*)::int AS count,
      MIN(started_at) AS first, MAX(ended_at) AS last
    FROM work_logs
    WHERE cancelled_at IS NULL AND work_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY employee_id, work_date`;
  const employeeIds = [...new Set(logs.map((row) => row.employee_id))];
  const [records, employees] = await Promise.all([
    client.attendanceRecord.findMany({
      where: { employeeId: { in: employeeIds }, workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
      select: { employeeId: true, workDate: true, type: true, clockInAt: true, clockOutAt: true, breakMinutes: true },
    }),
    client.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { id: true, code: true, name: true, department: { select: { name: true } } },
      orderBy: { code: "asc" },
    }),
  ]);
  const recordOf = new Map(records.map((row) => [`${row.employeeId} ${toIsoDate(row.workDate)}`, row]));
  const days: WorkTimeDay[] = logs.map((log) => {
    const date = toIsoDate(log.work_date);
    const record = recordOf.get(`${log.employee_id} ${date}`) ?? null;
    return {
      employeeId: log.employee_id,
      date,
      type: record?.type ?? null,
      clockInAt: record?.clockInAt ?? null,
      clockOutAt: record?.clockOutAt ?? null,
      workMinutes: log.minutes,
      logCount: log.count,
      ...reconcileDay(log, record, { date, today }),
    };
  });
  const rows = employees.map((employee) => {
    const own = days.filter((day) => day.employeeId === employee.id);
    // 勤務時間がわかる日だけで、工数の割合を求める
    const settled = own.filter((day) => day.attendedMinutes !== null && day.attendedMinutes > 0);
    const attendedMinutes = settled.reduce((total, day) => total + day.attendedMinutes!, 0);
    const settledWork = settled.reduce((total, day) => total + day.workMinutes, 0);
    return {
      employee,
      workDays: own.length,
      workMinutes: own.reduce((total, day) => total + day.workMinutes, 0),
      attendedMinutes,
      /** 直接作業率(%)。勤務時間のうち、製造指示の作業に使った時間の割合 */
      directRate: attendedMinutes > 0 ? Math.round((settledWork / attendedMinutes) * 1000) / 10 : null,
      issueDays: own.filter((day) => day.issues.length > 0).length,
    };
  });
  const nameOf = new Map(employees.map((employee) => [employee.id, employee]));
  const issues = days
    .filter((day) => day.issues.length > 0)
    .map((day) => ({ ...day, employee: nameOf.get(day.employeeId)! }))
    .toSorted((a, b) => b.date.localeCompare(a.date) || a.employee.code.localeCompare(b.employee.code));
  return { rows, issues };
}
