import { standardBreak, toMinute } from "@/features/attendance/calc";
import { approveCorrection, correctAttendance, requestCorrection } from "@/features/attendance/correction-service";
import { grantStatutoryLeave } from "@/features/attendance/leave-grant-service";
import { approveLeave, rejectLeave, requestLeave } from "@/features/attendance/leave-service";
import { correctionSchema, leaveRequestSchema } from "@/features/attendance/schema";
import * as attendance from "@/features/attendance/service";
import { loadScheduleRules } from "@/features/schedules/queries";
import type { WorkHours } from "@/features/schedules/schedule";
import { setShiftsSchema } from "@/features/schedules/schema";
import { setShifts } from "@/features/schedules/service";
import type { Employee, Prisma, WorkPattern } from "@/generated/prisma/client";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { businessToday, formatTime, fromIsoDate } from "@/lib/format";
import { addMonths, datesBetween, monthRange, timeOn, weekdayOf } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { type Account, Day, type World, createRandom } from "./world";

/** 先月の勤怠を、デモで申請できるように残しておく社員 */
const UNSUBMITTED = "E0005";
/** 先月の勤怠を、承認待ちで残しておく社員 */
const WAITING = ["E0016", "E0019"];
/** 2 か月前に、残業が続いた社員 */
const BUSY = "E0014";
/** 同じ月の土曜日に、機械の点検で出勤した社員 */
const HOLIDAY_WORKERS = ["E0013", "E0014"];
/** 休憩も打刻している社員 */
const BREAK_PUNCHERS = ["E0005", "E0016", "E0017"];
/** 毎月 15 日からの 1 週間は、早番と遅番に分かれて、機械を長く動かす */
const SHIFTS: Record<string, string> = { E0016: "EARLY", E0015: "LATE" };
/** 半日の有給休暇を取る社員 */
const HALF_DAY_TAKERS = ["E0010", "E0012", "E0018"];
/** 昨日の退勤を打刻し忘れた社員。休みでない人を先頭から 1 人選び、デモで直せるように残しておく */
const FORGOT_YESTERDAY = ["E0011", "E0010", "E0012"];
/** 今日、有給休暇を取っている社員 */
const OFF_TODAY = "E0018";
/** おとといの退勤を打刻し忘れ、昨日修正を申請した社員 */
const WAITING_CORRECTION = "E0006";

const LEAVE_REASONS = ["私用のため", "私用のため", "通院のため", "子どもの学校行事のため", "役所の手続きのため"];

type Absence = { type: "PAID_LEAVE" | "SPECIAL_LEAVE" | "HALF_LEAVE" | "ABSENCE"; dates: string[]; reason: string };
type Times = Pick<Prisma.AttendanceRecordCreateManyInput, "breakMinutes" | "notes"> & {
  clockInAt: Date;
  clockOutAt: Date;
  /** 打刻した休憩 */
  rest: { startedAt: Date; endedAt: Date } | null;
};

const keyOf = (code: string, date: string) => `${code} ${date}`;

/** 社員の休みと出退勤。休みの日に作業実績を付けないよう、最初に決めておく */
export class Staff {
  private readonly absences = new Map<string, Absence[]>();
  private readonly times = new Map<string, Times>();
  /** 退勤を打刻し忘れた日 */
  private readonly forgotten = new Set<string>();
  private readonly random = createRandom(7);
  private readonly members: Employee[];
  private readonly busyMonth: string;

  static async create(world: World) {
    const [patterns, setting, rules] = await Promise.all([
      db.workPattern.findMany(),
      db.companySetting.findUniqueOrThrow({ where: { id: 1 } }),
      loadScheduleRules(db),
    ]);
    return new Staff(world, patterns, rules.companyHours, setting.breakAfterMinutes);
  }

  private constructor(
    private readonly world: World,
    private readonly patterns: WorkPattern[],
    private readonly companyHours: WorkHours,
    private readonly breakAfterMinutes: number,
  ) {
    this.busyMonth = addMonths(world.today.slice(0, 7), -2);
    this.members = [...world.employees.values()].filter(
      (row) => !row.retirementDate || row.retirementDate >= fromIsoDate(world.today),
    );
    for (const { code } of this.members) this.planAbsences(code);
    for (const employee of this.members) {
      for (const date of world.dates.filter((row) => this.hasAttendance(employee, row) && !this.isOff(employee.code, row))) {
        this.times.set(keyOf(employee.code, date), this.planTimes(employee, date));
      }
    }
    this.planForgotten();
  }

  // ---- 予定 ------------------------------------------------

  private planAbsences(code: string) {
    const { dates } = this.world;
    const rows: Absence[] = [];
    const add = (type: Absence["type"], days: string[], reason: string) => {
      const isFree = days.every((date) => rows.every((row) => !row.dates.includes(date)));
      if (isFree && days.length > 0) rows.push({ type, dates: days, reason });
    };
    if (code === "E0012") add("SPECIAL_LEAVE", dates.slice(44, 46), "忌引");
    if (code === "E0020") add("ABSENCE", dates.slice(71, 72), "発熱のため");
    // 利用者のいる社員は毎日の業務を担当するため、作業者のほかは休まないことにする
    const count = this.accountOf(code) && code !== UNSUBMITTED ? 0 : this.random.int(3, 6);
    for (let index = 0; index < count; index++) {
      add("PAID_LEAVE", [this.random.pick(dates)], this.random.pick(LEAVE_REASONS));
    }
    if (HALF_DAY_TAKERS.includes(code)) add("HALF_LEAVE", [this.random.pick(dates.slice(5))], "午前中に通院するため");
    this.absences.set(code, rows);
  }

  private planTimes(employee: Employee, date: string): Times {
    const { random } = this;
    const { code, position } = employee;
    const hours = this.hoursOn(code, date);
    const at = (time: string, offset: number) => toMinute(new Date(timeOn(date, time).getTime() + offset * 60_000));
    const isPartTime = this.isPartTime(code);
    const isHalf = this.absenceOn(code, date)?.type === "HALF_LEAVE";
    const isLate = !isPartTime && random.chance(0.008);
    const isEarly = !isPartTime && !isHalf && !this.accountOf(code) && random.chance(0.01);
    // 製造部は、ほかの部署より残業が多い
    const isFactory = position.includes("担当");
    const isBusy = code === BUSY && date.startsWith(this.busyMonth);
    const overtime = isBusy
      ? random.int(130, 185)
      : random.chance(isFactory ? 0.45 : 0.25)
        ? random.int(20, isFactory ? 110 : 70)
        : random.int(2, 14);

    const clockInAt = isHalf
      ? at("13:00", -random.int(3, 10))
      : at(hours.startTime, isLate ? random.int(8, 40) : -random.int(2, isPartTime ? 12 : 25));
    const clockOutAt = at(hours.endTime, isPartTime ? random.int(1, 10) : isEarly ? -random.int(45, 150) : overtime);
    const rest = BREAK_PUNCHERS.includes(code) ? { startedAt: at("12:00", 0), endedAt: at("13:00", -random.int(0, 5)) } : null;
    return {
      clockInAt,
      clockOutAt,
      rest,
      breakMinutes: rest
        ? (rest.endedAt.getTime() - rest.startedAt.getTime()) / 60_000
        : standardBreak(clockInAt, clockOutAt, { ...hours, breakAfterMinutes: this.breakAfterMinutes }),
      notes: isHalf ? "午前中に通院するため" : isEarly ? "体調不良のため早退" : isLate ? "電車の遅れ" : "",
    };
  }

  private planForgotten() {
    const { dates } = this.world;
    const yesterday = dates.at(-1)!;
    const forgot = FORGOT_YESTERDAY.find((code) => this.times.has(keyOf(code, yesterday)));
    if (forgot) this.forgotten.add(keyOf(forgot, yesterday));
    this.forgotten.add(keyOf(WAITING_CORRECTION, dates.at(-2)!));
    for (const key of this.times.keys()) {
      const isRecent = dates.slice(-2).some((date) => key.endsWith(date));
      if (!isRecent && this.random.chance(0.006)) this.forgotten.add(key);
    }
  }

  /** 出勤と退勤の両方を忘れた日。デモで修正を申請できるように残しておく */
  private isBlank(code: string, date: string) {
    const lastMonth = addMonths(this.world.today.slice(0, 7), -1);
    return code === UNSUBMITTED && date === this.world.dates.filter((row) => row.startsWith(lastMonth)).at(9);
  }

  private hasAttendance = (employee: Employee, date: string) =>
    fromIsoDate(date) >= employee.hireDate && !this.isBlank(employee.code, date);

  private accountOf(code: string) {
    const email = this.world.employees.get(code)?.email;
    const account = DEMO_ACCOUNTS.find((row) => row.email === email)?.email.split("@")[0];
    // システム管理者は、業務を行わない
    return account && account !== "admin" ? (account as Account) : null;
  }

  private hasAccount = ({ email }: Employee) => DEMO_ACCOUNTS.some((row) => row.email === email);

  private absenceOn = (code: string, date: string) => this.absences.get(code)?.find((row) => row.dates.includes(date));

  private patternOn(code: string, date: string) {
    const day = Number(date.slice(8));
    const pattern = this.isPartTime(code) ? "PART" : day >= 15 && day <= 21 ? SHIFTS[code] : undefined;
    return this.patterns.find((row) => row.code === pattern);
  }

  private hoursOn = (code: string, date: string): WorkHours => this.patternOn(code, date) ?? this.companyHours;

  isOff = (code: string, date: string) => {
    const absence = this.absenceOn(code, date);
    return absence !== undefined && absence.type !== "HALF_LEAVE";
  };
  isPartTime = (code: string) => this.world.employees.get(code)?.employmentType === "PART_TIME";

  /** 出勤から退勤までの予定。記録を忘れた日は、所定の勤務時間どおりに働いたことにする */
  presenceOn(code: string, date: string) {
    if (this.isOff(code, date)) return null;
    const hours = this.hoursOn(code, date);
    const scheduled = { startsAt: timeOn(date, hours.startTime), endsAt: timeOn(date, hours.endTime) };
    const times = this.times.get(keyOf(code, date));
    return { ...scheduled, clockInAt: times?.clockInAt ?? scheduled.startsAt, clockOutAt: times?.clockOutAt ?? scheduled.endsAt };
  }

  // ---- 打刻 ------------------------------------------------

  /**
   * 打刻を記録する。件数が多いため、1 件ずつ打刻するサービスは通さずにまとめて登録する。
   * 打刻は時刻を残すだけで、監査ログや集計を伴わない。
   */
  async recordAttendance() {
    const { dates, calendar, employees } = this.world;
    const rows = [...this.times].map(([key, { clockInAt, clockOutAt, breakMinutes, notes }]) => {
      const [code, date] = key.split(" ") as [string, string];
      const isForgotten = this.forgotten.has(key);
      return {
        employeeId: employees.get(code)!.id,
        workDate: fromIsoDate(date),
        clockInAt,
        clockOutAt: isForgotten ? null : clockOutAt,
        breakMinutes: isForgotten ? 0 : breakMinutes,
        notes,
      };
    });
    const { from, to } = monthRange(this.busyMonth);
    const saturday = datesBetween(from, to).filter((date) => weekdayOf(date) === 6)[2]!;
    for (const code of calendar.isWorking(saturday) ? [] : HOLIDAY_WORKERS) {
      rows.push({
        employeeId: employees.get(code)!.id,
        workDate: fromIsoDate(saturday),
        clockInAt: timeOn(saturday, "08:55"),
        clockOutAt: timeOn(saturday, "15:40"),
        breakMinutes: 60,
        notes: "機械の定期点検",
      });
    }
    await this.createRecords(rows);
    await this.recordBreaks(dates);
  }

  /** 今日の、now までの打刻。利用者のいない社員だけが出勤している。利用者は、デモで打刻を試せる */
  async recordToday(now: Date) {
    const { today, calendar } = this.world;
    if (!calendar.isWorking(today) || businessToday(now) !== today) return;
    const recorded = await db.attendanceRecord.findMany({ where: { workDate: fromIsoDate(today) } });
    const absent = new Set(recorded.map((row) => row.employeeId));
    const rows = this.members
      .filter((employee) => !this.hasAccount(employee) && !absent.has(employee.id))
      .map((employee) => ({ employeeId: employee.id, ...this.planTimes(employee, today) }))
      .filter((row) => row.clockInAt <= now)
      .map(({ employeeId, clockInAt, clockOutAt, breakMinutes, notes }) => {
        const isFinished = clockOutAt <= now;
        return {
          employeeId,
          workDate: fromIsoDate(today),
          clockInAt,
          clockOutAt: isFinished ? clockOutAt : null,
          breakMinutes: isFinished ? breakMinutes : 0,
          notes: isFinished ? notes : "",
        };
      });
    await this.createRecords(rows);
  }

  private async createRecords(rows: { employeeId: string; workDate: Date }[]) {
    await db.attendanceRecord.createMany({ data: rows });
    const months = new Set(rows.map((row) => `${row.employeeId} ${row.workDate.toISOString().slice(0, 7)}`));
    await db.attendanceMonth.createMany({
      data: [...months].map((key) => {
        const [employeeId, month] = key.split(" ") as [string, string];
        return { employeeId, month: fromIsoDate(`${month}-01`) };
      }),
      skipDuplicates: true,
    });
  }

  private async recordBreaks(dates: string[]) {
    const records = await db.attendanceRecord.findMany({
      where: { employee: { code: { in: BREAK_PUNCHERS } }, workDate: { lte: fromIsoDate(dates.at(-1)!) } },
      include: { employee: true },
    });
    await db.attendanceBreak.createMany({
      data: records.flatMap((record) => {
        const rest = this.times.get(keyOf(record.employee.code, record.workDate.toISOString().slice(0, 10)))?.rest;
        return rest ? [{ attendanceRecordId: record.id, ...rest }] : [];
      }),
    });
  }

  // ---- 1 日の業務 ------------------------------------------

  async run(day: Day) {
    if (day.date === this.firstDateOf(day.date.slice(0, 7))) await this.startMonth(day);
    await this.correct(day);
    await this.requestLeaves(day);
  }

  private firstDateOf = (month: string) => this.world.dates.find((date) => date.startsWith(month));

  /** 月の最初の稼働日に、次の月の早番と遅番を決め、有給休暇を付与する */
  private async startMonth(day: Day) {
    const month = day.date.slice(0, 7);
    if (day.date !== this.world.dates[0]) await grantStatutoryLeave(day.as("hr"));
    for (const target of day.date === this.world.dates[0] ? [month, addMonths(month, 1)] : [addMonths(month, 1)]) {
      for (const [code, pattern] of Object.entries(SHIFTS)) {
        await setShifts(
          day.as("hr"),
          setShiftsSchema.parse({
            target: this.world.employees.get(code)!.id,
            from: `${target}-15`,
            to: `${target}-21`,
            pattern: this.patterns.find((row) => row.code === pattern)!.id,
            days: "WORKING",
            notes: "機械の稼働時間を延ばすため",
          }),
        );
      }
    }
  }

  /** 前の日に打刻を忘れた分を直す。利用者のいる社員は自分で申請し、いない社員の分は人事が直す */
  private async correct(day: Day) {
    const { dates, employees } = this.world;
    const previous = dates[dates.indexOf(day.date) - 1];
    if (!previous) return;
    for (const employee of employees.values()) {
      const key = keyOf(employee.code, previous);
      const times = this.times.get(key);
      if (!times || !this.forgotten.has(key)) continue;
      const input = correctionSchema.parse({
        employeeId: employee.id,
        workDate: previous,
        type: this.absenceOn(employee.code, previous)?.type ?? "WORK",
        startTime: formatTime(times.clockInAt),
        endTime: formatTime(times.clockOutAt),
        breakMinutes: String(times.breakMinutes),
        notes: times.notes,
        reason: "退勤の打刻を忘れたため",
      });
      const account = this.accountOf(employee.code);
      if (!account) {
        await correctAttendance(day.as("hr"), input);
        continue;
      }
      const { id } = await requestCorrection(day.as(account), input);
      if (employee.code === WAITING_CORRECTION && day.daysAgo === 1) continue;
      await approveCorrection(day.as(account === "hr" ? "management" : "hr"), { id, version: 1 });
    }
  }

  /** 利用者のいない社員の分は、人事が代わりに申請する */
  private actorsFor(day: Day, employee: Employee) {
    const requester = this.accountOf(employee.code) ?? "hr";
    return { requester: day.as(requester), approver: day.as(requester === "hr" ? "management" : "hr") };
  }

  /** 休暇は、3 稼働日前までに申請し、その日のうちに承認する。欠勤は、その日に人事が記録する */
  private async requestLeaves(day: Day) {
    const { dates } = this.world;
    const today = dates.indexOf(day.date);
    for (const employee of this.members) {
      for (const { type, dates: days, reason } of this.absences.get(employee.code)!) {
        const first = days[0]!;
        if (fromIsoDate(first) < employee.hireDate) continue;
        if (type === "ABSENCE") {
          if (first !== day.date) continue;
          const blank = { startTime: "", endTime: "", breakMinutes: "0", notes: reason, reason: "本人から電話で連絡があったため" };
          await correctAttendance(
            day.as("hr"),
            correctionSchema.parse({ employeeId: employee.id, workDate: first, type, ...blank }),
          );
          continue;
        }
        if (dates[Math.max(0, dates.indexOf(first) - 3)] !== dates[today]) continue;
        const { requester, approver } = this.actorsFor(day, employee);
        const input = { employeeId: employee.id, type, startDate: first, endDate: days.at(-1)!, reason };
        const { id } = await requestLeave(requester, leaveRequestSchema.parse(input));
        await approveLeave(approver, { id, version: 1 });
      }
    }
    await this.requestUpcoming(day);
  }

  /** 今日の休暇、却下された休暇、デモで承認できる休暇 */
  private async requestUpcoming(day: Day) {
    const request = (account: Account, code: string, date: string, reason: string) =>
      requestLeave(
        day.as(account),
        leaveRequestSchema.parse({
          employeeId: this.world.employees.get(code)!.id,
          type: "PAID_LEAVE",
          startDate: date,
          endDate: date,
          reason,
        }),
      );
    if (day.daysAgo === 5 && this.world.calendar.isWorking(this.world.today)) {
      const { id } = await request("hr", OFF_TODAY, this.world.today, "私用のため");
      await approveLeave(day.as("management"), { id, version: 1 });
    }
    if (day.daysAgo === 4) {
      const { id } = await request("warehouse", "E0008", day.shift(11), "私用のため");
      await rejectLeave(day.as("hr"), { id, version: 1 }, "大口の出荷が重なる日のため、別の日にしてください。");
    }
    if (day.daysAgo === 1) await request("sales", "E0003", day.shift(9), "家族の行事のため");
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
      const { requester, approver } = this.actorsFor(day, employee);
      await attendance.requestAttendanceApproval(requester, { id, version });
      if (isLast && WAITING.includes(employee.code)) continue;
      await attendance.approveAttendance(approver, { id, version: version + 1 });
    }
  }
}
