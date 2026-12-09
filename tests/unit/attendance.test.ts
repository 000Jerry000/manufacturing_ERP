import { describe, expect, it } from "vitest";
import {
  type AttendanceDay,
  dayTotals,
  isComplete,
  lateNightMinutes,
  reconcileDay,
  standardBreak,
  sumTotals,
  toMinute,
} from "@/features/attendance/calc";
import {
  addMonthsToDate,
  expiryOf,
  leaveBalance,
  leaveObligation,
  nextStatutoryGrant,
  statutoryGrants,
} from "@/features/attendance/leave-balance";
import { correctionSchema } from "@/features/attendance/schema";
import { hoursText, minutesOutsideHours, scheduledMinutes, schedulerOf } from "@/features/schedules/schedule";
import { formatMinutes, fromIsoDate } from "@/lib/format";
import { WorkCalendar, addMonths, monthRange, timeOn } from "@/lib/work-calendar";

const DATE = "2026-12-07";
const at = (time: string, nextDay = false) => timeOn(DATE, time, nextDay);
const work = (start: string, end: string, breakMinutes = 60, nextDay = false): AttendanceDay => ({
  type: "WORK",
  clockInAt: at(start),
  clockOutAt: at(end, nextDay),
  breakMinutes,
});
const companyHours = { startTime: "08:30", endTime: "17:30", breakMinutes: 60 };
const workingDay = { date: DATE, schedule: { isWorking: true, hours: companyHours }, overtimeAfterMinutes: 480 };
const holiday = { ...workingDay, schedule: { isWorking: false, hours: null } };

describe("勤務時間の計算", () => {
  it("時刻は日本時間で、秒を切り捨てて扱う", () => {
    expect(at("08:30").toISOString()).toBe("2026-12-06T23:30:00.000Z");
    expect(at("01:15", true).toISOString()).toBe("2026-12-07T16:15:00.000Z");
    expect(toMinute(new Date("2026-12-06T23:30:59.900Z"))).toEqual(at("08:30"));
  });

  it("8 時間を超えた分を残業とする", () => {
    expect(dayTotals(work("08:30", "17:30"), workingDay)).toMatchObject({
      workDays: 1,
      workedMinutes: 480,
      overtimeMinutes: 0,
      lateCount: 0,
    });
    expect(dayTotals(work("08:30", "19:45"), workingDay)).toMatchObject({ workedMinutes: 615, overtimeMinutes: 135 });
  });

  it("休業日の勤務は、すべて休日勤務とし、遅刻も数えない", () => {
    expect(dayTotals(work("10:00", "20:00"), holiday)).toMatchObject({
      workedMinutes: 540,
      overtimeMinutes: 0,
      holidayMinutes: 540,
      lateCount: 0,
    });
  });

  it("始業時刻を過ぎた出勤を遅刻とする。勤務時間が決まっていない社員と半日の休暇は除く", () => {
    const late = work("08:31", "17:30");
    expect(dayTotals(late, workingDay)).toMatchObject({ lateCount: 1, lateMinutes: 1, earlyCount: 0 });
    expect(dayTotals(late, { ...workingDay, schedule: { isWorking: true, hours: null } }).lateCount).toBe(0);
    expect(dayTotals({ ...work("13:00", "17:30", 0), type: "HALF_LEAVE" }, workingDay)).toMatchObject({
      workDays: 0.5,
      leaveDays: 0.5,
      lateCount: 0,
      workedMinutes: 270,
    });
  });

  it("終業時刻より前の退勤を早退とする。遅番の日は、遅番の時刻と比べる", () => {
    expect(dayTotals(work("08:30", "16:00"), workingDay)).toMatchObject({ earlyCount: 1, earlyMinutes: 90, lateCount: 0 });
    const lateShift = { isWorking: true, hours: { startTime: "10:30", endTime: "19:30", breakMinutes: 60 } };
    const day = work("10:25", "19:35");
    expect(dayTotals(day, { ...workingDay, schedule: lateShift })).toMatchObject({ lateCount: 0, earlyCount: 0 });
    expect(dayTotals(day, workingDay)).toMatchObject({ lateCount: 1, lateMinutes: 115 });
  });

  it("夜勤では、翌日の終業時刻と比べ、打刻した休憩を深夜の時間から引く", () => {
    const night = { isWorking: true, hours: { startTime: "22:00", endTime: "07:00", breakMinutes: 60 } };
    const day = {
      ...work("21:55", "07:00", 60, true),
      breaks: [{ startedAt: at("02:00", true), endedAt: at("03:00", true) }],
    };
    expect(dayTotals(day, { ...workingDay, schedule: night })).toMatchObject({
      workedMinutes: 485,
      overtimeMinutes: 5,
      earlyCount: 0,
      lateCount: 0,
      lateNightMinutes: 360,
    });
  });

  it("22 時から翌 5 時までを深夜とする", () => {
    expect(lateNightMinutes(DATE, at("13:00"), at("22:00"))).toBe(0);
    expect(lateNightMinutes(DATE, at("13:00"), at("22:30"))).toBe(30);
    expect(lateNightMinutes(DATE, at("21:00"), at("06:00", true))).toBe(420);
    expect(lateNightMinutes(DATE, at("04:00"), at("13:00"))).toBe(60);
  });

  it("休暇・欠勤・未入力・退勤前を区別する", () => {
    const leave: AttendanceDay = { type: "PAID_LEAVE", clockInAt: null, clockOutAt: null, breakMinutes: 0 };
    expect(dayTotals(leave, workingDay)).toMatchObject({ leaveDays: 1, workDays: 0 });
    expect(dayTotals({ ...leave, type: "ABSENCE" }, workingDay)).toMatchObject({ absenceDays: 1, leaveDays: 0 });
    expect(dayTotals(null, workingDay).workDays).toBe(0);
    const working = { ...work("08:30", "17:30"), clockOutAt: null };
    expect(dayTotals(working, workingDay)).toMatchObject({ workDays: 1, workedMinutes: 0 });
    expect([leave, working, { ...leave, type: "HALF_LEAVE" as const }].map(isComplete)).toEqual([true, false, false]);
  });

  it("設定した時間を超える日だけ、所定の休憩を差し引く", () => {
    const rule = { breakMinutes: 60, breakAfterMinutes: 360 };
    expect(standardBreak(at("08:30"), at("14:30"), rule)).toBe(0);
    expect(standardBreak(at("08:30"), at("14:31"), rule)).toBe(60);
  });

  it("日ごとの結果を合計する", () => {
    const total = sumTotals([dayTotals(work("08:30", "18:30"), workingDay), dayTotals(work("09:00", "12:00", 0), holiday)]);
    expect(total).toMatchObject({ workDays: 2, workedMinutes: 720, overtimeMinutes: 60, holidayMinutes: 180 });
    expect(formatMinutes(total.workedMinutes + 5)).toBe("12:05");
  });
});

describe("勤怠の修正の入力", () => {
  const input = {
    employeeId: "019b0000-0000-7000-8000-000000000001",
    workDate: DATE,
    type: "ABSENCE",
    startTime: "08:30",
    endTime: "17:30",
    breakMinutes: "60",
    notes: "",
    reason: "打刻を忘れたため",
  } as const;

  it("欠勤と、記録を消す場合は、画面に残っている時刻を使わない", () => {
    const blank = { startTime: null, endTime: null, breakMinutes: 0 };
    expect(correctionSchema.parse(input)).toMatchObject({ type: "ABSENCE", ...blank });
    expect(correctionSchema.parse({ ...input, type: "DELETE" })).toMatchObject({ type: null, ...blank });
    expect(correctionSchema.parse({ ...input, type: "WORK", endTime: "" })).toMatchObject({
      startTime: "08:30",
      endTime: null,
      breakMinutes: 60,
    });
  });

  it("理由と、正しい時刻が必要", () => {
    expect(correctionSchema.safeParse({ ...input, reason: " " }).success).toBe(false);
    expect(correctionSchema.safeParse({ ...input, type: "WORK", startTime: "25:00" }).success).toBe(false);
  });
});

describe("勤務予定", () => {
  const rules = { calendar: new WorkCalendar(), companyHours };
  const late = { name: "遅番", startTime: "10:30", endTime: "19:30", breakMinutes: 60 };
  const saturday = "2026-12-12";

  it("日ごとの予定、いつもの勤務、会社の所定の時間の順に使う", () => {
    const scheduleOn = schedulerOf(rules, {
      employmentType: "REGULAR",
      workPattern: null,
      shifts: [
        { workDate: fromIsoDate("2026-12-08"), notes: "", workPattern: late },
        { workDate: fromIsoDate("2026-12-09"), notes: "振替の休み", workPattern: null },
        { workDate: fromIsoDate(saturday), notes: "", workPattern: late },
      ],
    });
    expect(scheduleOn(DATE)).toMatchObject({ isWorking: true, hours: companyHours, isShift: false, patternName: "" });
    expect(scheduleOn("2026-12-08")).toMatchObject({ isWorking: true, hours: { startTime: "10:30" }, patternName: "遅番" });
    expect(scheduleOn("2026-12-09")).toMatchObject({ isWorking: false, hours: null, notes: "振替の休み" });
    expect(scheduleOn(saturday).isWorking, "土曜日でも、予定を登録した日は勤務する日になる").toBe(true);
    expect(scheduleOn("2026-12-13").isWorking).toBe(false);
  });

  it("勤務パターンを決めていないパートは、勤務時間が決まっていないものとする", () => {
    const person = { employmentType: "PART_TIME" as const, shifts: [] };
    expect(schedulerOf(rules, { ...person, workPattern: null })(DATE)).toMatchObject({ isWorking: true, hours: null });
    expect(schedulerOf(rules, { ...person, workPattern: late })(DATE).hours?.startTime).toBe("10:30");
  });

  it("所定の勤務時間は、日をまたぐ勤務でも求められる", () => {
    const night = { startTime: "22:00", endTime: "07:00", breakMinutes: 60 };
    expect([companyHours, night, null].map(scheduledMinutes)).toEqual([480, 480, 0]);
    expect([companyHours, night].map(hoursText)).toEqual(["8:30〜17:30", "22:00〜翌7:00"]);
  });

  it("作業のうち、所定の勤務時間の外だった分を時間外とする", () => {
    const outside = (start: string, end: string, minutes: number, schedule: typeof workingDay.schedule = workingDay.schedule) =>
      minutesOutsideHours(DATE, schedule, { startedAt: at(start), endedAt: at(end), minutes });
    expect(outside("09:00", "12:00", 180)).toBe(0);
    expect(outside("16:00", "19:00", 180)).toBe(90);
    expect(outside("07:30", "09:00", 90)).toBe(60);
    expect(outside("18:00", "19:00", 60)).toBe(60);
    expect(minutesOutsideHours(DATE, holiday.schedule, { startedAt: at("09:00"), endedAt: at("12:00"), minutes: 170 })).toBe(170);
    const undecided = { isWorking: true, hours: null };
    expect(minutesOutsideHours(DATE, undecided, { startedAt: at("19:00"), endedAt: at("20:00"), minutes: 60 })).toBe(0);
  });
});

describe("有給休暇", () => {
  it("勤続年数に応じて付与し、2 年で消滅する", () => {
    const grants = statutoryGrants("2019-04-01", "2026-12-01");
    expect(grants.map((row) => row.days)).toEqual([10, 11, 12, 14, 16, 18, 20, 20]);
    expect(grants[0]!.grantedOn).toBe("2019-10-01");
    expect(expiryOf("2025-10-01")).toBe("2027-09-30");
    expect(nextStatutoryGrant("2019-04-01", "2026-12-01")).toEqual({ grantedOn: "2027-10-01", days: 20 });
    expect(statutoryGrants("2026-08-01", "2026-12-01")).toEqual([]);
  });

  it("付与する月にない日は、その月の末日にする", () => {
    expect(addMonthsToDate("2025-08-31", 6)).toBe("2026-02-28");
    expect(expiryOf("2024-02-29")).toBe("2026-02-27");
  });

  const grant = (id: string, grantedOn: string, days: number) => ({ id, grantedOn, expiresOn: expiryOf(grantedOn), days });
  const grants = [grant("new", "2026-04-01", 20), grant("old", "2025-04-01", 2)];

  it("期限の近い付与から使い、半日も数える", () => {
    const uses = [
      { date: "2026-05-11", days: 1 },
      { date: "2026-06-01", days: 0.5 },
      { date: "2026-07-01", days: 1 },
    ];
    const balance = leaveBalance(grants, uses, "2026-12-01");
    expect(balance.grants.map((row) => [row.id, row.used])).toEqual([["old", 2], ["new", 0.5]]);
    expect(balance).toMatchObject({ remaining: 19.5, shortage: 0 });
  });

  it("付与の前と、期限が過ぎたあとの休暇には使えない", () => {
    expect(leaveBalance(grants, [{ date: "2025-03-31", days: 1 }], "2026-12-01").shortage).toBe(1);
    const expired = leaveBalance(grants, [], "2027-04-01");
    expect(expired.remaining, "2025 年に付与した分は、2027 年 3 月 31 日で消滅する").toBe(20);
    expect(expired.grants[0]).toMatchObject({ id: "old", isExpired: true });
  });

  it("10 日以上を付与した日から 1 年の間に、5 日を取る", () => {
    const uses = [
      { date: "2026-03-31", days: 1 },
      { date: "2026-04-01", days: 1 },
      { date: "2026-10-01", days: 0.5 },
    ];
    expect(leaveObligation(grants, uses, "2026-12-01")).toEqual({
      from: "2026-04-01",
      deadline: "2027-03-31",
      taken: 1.5,
      rest: 3.5,
    });
    expect(leaveObligation([grant("few", "2026-04-01", 7)], uses, "2026-12-01")).toBeNull();
  });
});

describe("月の計算", () => {
  it("年をまたいで前後の月を求め、うるう年の末日も正しく返す", () => {
    expect([addMonths("2026-12", 1), addMonths("2026-01", -1), addMonths("2026-03", -12)]).toEqual([
      "2027-01",
      "2025-12",
      "2025-03",
    ]);
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});

describe("工数と勤怠の照合", () => {
  const date = "2026-11-10";
  const today = "2026-12-01";
  const at = (time: string, nextDay = false) => timeOn(date, time, nextDay);
  const work = (first: string, last: string, minutes: number) => ({ minutes, first: at(first), last: at(last) });
  const day = (clockIn: string | null, clockOut: string | null, breakMinutes = 60) => ({
    type: "WORK" as const,
    clockInAt: clockIn ? at(clockIn) : null,
    clockOutAt: clockOut ? at(clockOut) : null,
    breakMinutes,
  });

  it("出勤から退勤までの中で、勤務時間を超えない工数は食い違いなし", () => {
    expect(reconcileDay(work("08:30", "17:00", 420), day("08:25", "17:30"), { date, today })).toEqual({
      attendedMinutes: 485,
      issues: [],
    });
    // 打刻は分単位なので、同じ分のうちに始めた作業は、出勤より前とみなさない
    expect(
      reconcileDay({ minutes: 30, first: new Date(at("08:25").getTime() + 40_000), last: at("08:55") }, day("08:25", "17:30"), {
        date,
        today,
      }).issues,
    ).toEqual([]);
  });

  it("勤怠がない日、休みの日、時刻の外、勤務時間の超過、退勤もれを知らせる", () => {
    expect(reconcileDay(work("08:30", "09:30", 60), null, { date, today }).issues).toEqual(["NO_RECORD"]);
    expect(reconcileDay(work("08:30", "09:30", 60), day(null, null), { date, today }).issues).toEqual(["NO_RECORD"]);
    expect(
      reconcileDay(work("08:30", "09:30", 60), { ...day(null, null), type: "PAID_LEAVE" }, { date, today }).issues,
    ).toEqual(["DAY_OFF"]);
    expect(reconcileDay(work("08:00", "18:00", 480), day("08:25", "17:30"), { date, today }).issues).toEqual([
      "OUTSIDE",
    ]);
    expect(reconcileDay(work("08:30", "17:30", 500), day("08:25", "17:30"), { date, today })).toEqual({
      attendedMinutes: 485,
      issues: ["OVER"],
    });
    expect(reconcileDay(work("08:30", "09:30", 60), day("08:25", null), { date, today }).issues).toEqual([
      "NO_CLOCK_OUT",
    ]);
    // 今日は、まだ働いている
    expect(reconcileDay(work("08:30", "09:30", 60), day("08:25", null), { date, today: date }).issues).toEqual([]);
    // 日をまたぐ勤務
    expect(
      reconcileDay(
        { minutes: 480, first: at("22:00"), last: at("06:00", true) },
        { ...day("21:55", null, 0), clockOutAt: at("06:30", true) },
        { date, today },
      ),
    ).toEqual({ attendedMinutes: 515, issues: [] });
  });
});
