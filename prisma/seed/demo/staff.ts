import { standardBreak, timeOn, toMinute } from "@/features/attendance/calc";
import { approveLeave, requestLeave } from "@/features/attendance/leave-service";
import { leaveRequestSchema } from "@/features/attendance/schema";
import * as attendance from "@/features/attendance/service";
import type { Employee, Prisma } from "@/generated/prisma/client";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { businessToday, fromIsoDate } from "@/lib/format";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { Day, type World, createRandom } from "./world";

/** 先月の勤怠を、デモで申請できるように残しておく社員 */
const UNSUBMITTED = "E0005";
/** 先月の勤怠を、承認待ちで残しておく社員 */
const WAITING = ["E0016", "E0019"];

type AttendanceData = Prisma.AttendanceRecordCreateManyInput & { workDate: Date; clockInAt: Date | null; clockOutAt: Date | null };

/** 利用者のいない社員の分は、人事が代わりに申請する */
function actorsFor(day: Day, employee: Employee) {
  const account = DEMO_ACCOUNTS.find((row) => row.email === employee.email)?.email.split("@")[0];
  const requester = account && account !== "admin" ? (account as Parameters<Day["as"]>[0]) : "hr";
  return { requester: day.as(requester), approver: day.as(requester === "hr" ? "management" : "hr") };
}

/** 社員の休みと出退勤。休みの日に作業実績を付けないよう、最初に決めておく */
export class Staff {
  private readonly leaves = new Map<string, Set<string>>();
  private readonly random = createRandom(7);
  private readonly members: Employee[];

  constructor(private readonly world: World) {
    this.members = [...world.employees.values()].filter(
      (row) => !row.retirementDate || row.retirementDate >= fromIsoDate(world.today),
    );
    for (const { code } of this.members) {
      // 利用者のいる社員は毎日の業務を担当するため、作業者のほかは休まないことにする
      const hasAccount = DEMO_ACCOUNTS.some((row) => this.accountOf(code) === row.email) && code !== UNSUBMITTED;
      const count = hasAccount ? 0 : this.random.int(3, 6);
      this.leaves.set(code, new Set(Array.from({ length: count }, () => this.random.pick(world.dates))));
    }
  }

  /** 出退勤を入力し忘れた日。デモで入力できるように残しておく */
  private isForgotten(code: string, date: string) {
    const lastMonth = addMonths(this.world.today.slice(0, 7), -1);
    return code === UNSUBMITTED && date === this.world.dates.filter((row) => row.startsWith(lastMonth)).at(9);
  }

  private hasAttendance = (employee: Employee, date: string) =>
    fromIsoDate(date) >= employee.hireDate && !this.isForgotten(employee.code, date);

  private accountOf(code: string) {
    return this.world.employees.get(code)?.email ?? null;
  }

  isOff = (code: string, date: string) => this.leaves.get(code)?.has(date) ?? false;
  isPartTime = (code: string) => this.world.employees.get(code)?.employmentType === "PART_TIME";

  /**
   * 打刻を記録する。件数が多いため、1 件ずつ打刻するサービスは通さずにまとめて登録する。
   * 打刻は時刻を残すだけで、監査ログや集計を伴わない。
   */
  async recordAttendance(now: Date) {
    const { dates, today, calendar } = this.world;
    const rows = this.members.flatMap((employee) =>
      dates
        .filter((date) => this.hasAttendance(employee, date) && !this.isOff(employee.code, date))
        .map((date) => this.recordOf(employee, date)),
    );
    // 今日は、利用者のいない社員だけが出勤している。利用者は、デモで打刻を試せる
    const accounts = new Set<string>(DEMO_ACCOUNTS.map((row) => row.email));
    if (calendar.isWorking(today) && businessToday(now) === today) {
      for (const employee of this.members.filter((row) => !row.email || !accounts.has(row.email))) {
        const record = this.recordOf(employee, today);
        if (!record.clockInAt || record.clockInAt > now) continue;
        const isFinished = record.clockOutAt! <= now;
        rows.push({ ...record, clockOutAt: isFinished ? record.clockOutAt : null, breakMinutes: isFinished ? record.breakMinutes : 0 });
      }
    }
    await db.attendanceRecord.createMany({ data: rows });
    const months = new Map(rows.map((row) => [`${row.employeeId} ${row.workDate.toISOString().slice(0, 7)}`, row]));
    await db.attendanceMonth.createMany({
      data: [...months.keys()].map((key) => {
        const [employeeId, month] = key.split(" ") as [string, string];
        return { employeeId, month: fromIsoDate(`${month}-01`) };
      }),
    });
  }

  private recordOf(employee: Employee, date: string): AttendanceData {
    const key = { employeeId: employee.id, workDate: fromIsoDate(date), notes: "", breakMinutes: 0 };
    const at = (time: string, offset: number) => toMinute(new Date(timeOn(date, time).getTime() + offset * 60_000));
    const isPartTime = this.isPartTime(employee.code);
    const isLate = !isPartTime && this.random.chance(0.008);
    const clockInAt = isPartTime
      ? at("09:00", -this.random.int(2, 12))
      : at("08:30", isLate ? this.random.int(8, 40) : -this.random.int(3, 25));
    // 製造部は、ほかの部署より残業が多い
    const isFactory = this.world.employees.get(employee.code)!.position.includes("担当");
    const overtime = this.random.chance(isFactory ? 0.45 : 0.25) ? this.random.int(20, isFactory ? 110 : 70) : this.random.int(2, 14);
    const clockOutAt = isPartTime ? at("15:00", this.random.int(1, 10)) : at("17:30", overtime);
    return {
      ...key,
      type: "WORK" as const,
      clockInAt,
      clockOutAt,
      breakMinutes: standardBreak(clockInAt, clockOutAt, 60),
      isManual: false,
      notes: isLate ? "電車の遅れ" : "",
    };
  }

  /** 有給休暇は、3 稼働日前までに申請し、その日のうちに承認する */
  async requestLeaves(day: Day) {
    const { dates } = this.world;
    const today = dates.indexOf(day.date);
    const targets = today === 0 ? dates.slice(0, 4) : dates.slice(today + 3, today + 4);
    for (const employee of this.members) {
      for (const date of targets.filter((row) => this.isOff(employee.code, row) && this.hasAttendance(employee, row))) {
        const { requester, approver } = actorsFor(day, employee);
        const { id } = await requestLeave(
          requester,
          leaveRequestSchema.parse({
            employeeId: employee.id,
            type: "PAID_LEAVE",
            startDate: date,
            endDate: date,
            reason: "私用のため",
          }),
        );
        await approveLeave(approver, { id, version: 1 });
      }
    }
  }

  /** 月が変わって 2 日目に、前の月の勤怠を申請し、承認する */
  async closeMonth(day: Day) {
    const month = addMonths(day.date.slice(0, 7), -1);
    const firstDays = this.world.dates.filter((date) => date.startsWith(day.date.slice(0, 7)));
    if (firstDays[1] !== day.date) return;
    const isLast = month === addMonths(this.world.today.slice(0, 7), -1);
    const sheets = await db.attendanceMonth.findMany({
      where: { month: fromIsoDate(`${month}-01`) },
      include: { employee: true },
      orderBy: { employee: { code: "asc" } },
    });
    for (const { id, version, employee } of sheets) {
      if (isLast && employee.code === UNSUBMITTED) continue;
      const { requester, approver } = actorsFor(day, employee);
      await attendance.requestAttendanceApproval(requester, { id, version });
      if (isLast && WAITING.includes(employee.code)) continue;
      await attendance.approveAttendance(approver, { id, version: version + 1 });
    }
  }
}
