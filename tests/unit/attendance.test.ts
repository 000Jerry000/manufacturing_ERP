import { describe, expect, it } from "vitest";
import {
  type AttendanceDay,
  dayTotals,
  isComplete,
  lateNightMinutes,
  standardBreak,
  sumTotals,
  timeOn,
  toMinute,
} from "@/features/attendance/calc";
import { attendanceSchema } from "@/features/attendance/schema";
import { formatMinutes } from "@/lib/format";
import { addMonths, monthRange } from "@/lib/work-calendar";

const DATE = "2026-12-07";
const at = (time: string, nextDay = false) => timeOn(DATE, time, nextDay);
const work = (start: string, end: string, breakMinutes = 60, nextDay = false): AttendanceDay => ({
  type: "WORK",
  clockInAt: at(start),
  clockOutAt: at(end, nextDay),
  breakMinutes,
});
const workingDay = { date: DATE, isWorking: true, startTime: "08:30" };
const holiday = { ...workingDay, isWorking: false };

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
    expect(dayTotals(late, workingDay).lateCount).toBe(1);
    expect(dayTotals(late, { ...workingDay, startTime: null }).lateCount).toBe(0);
    expect(dayTotals({ ...work("13:00", "17:30", 0), type: "HALF_LEAVE" }, workingDay)).toMatchObject({
      workDays: 0.5,
      leaveDays: 0.5,
      lateCount: 0,
      workedMinutes: 270,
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

  it("6 時間を超える日だけ、所定の休憩を差し引く", () => {
    expect(standardBreak(at("08:30"), at("14:30"), 60)).toBe(0);
    expect(standardBreak(at("08:30"), at("14:31"), 60)).toBe(60);
  });

  it("日ごとの結果を合計する", () => {
    const total = sumTotals([dayTotals(work("08:30", "18:30"), workingDay), dayTotals(work("09:00", "12:00", 0), holiday)]);
    expect(total).toMatchObject({ workDays: 2, workedMinutes: 720, overtimeMinutes: 60, holidayMinutes: 180 });
    expect(formatMinutes(total.workedMinutes + 5)).toBe("12:05");
  });
});

describe("勤怠の入力", () => {
  const input = {
    employeeId: "019b0000-0000-7000-8000-000000000001",
    workDate: DATE,
    type: "PAID_LEAVE",
    startTime: "08:30",
    endTime: "17:30",
    breakMinutes: "60",
    notes: "",
  } as const;

  it("休暇では、画面に残っている時刻を使わない", () => {
    expect(attendanceSchema.parse(input)).toMatchObject({ startTime: null, endTime: null, breakMinutes: 0 });
    expect(attendanceSchema.parse({ ...input, type: "WORK", endTime: "" })).toMatchObject({
      startTime: "08:30",
      endTime: null,
      breakMinutes: 60,
    });
    expect(attendanceSchema.safeParse({ ...input, type: "WORK", startTime: "25:00" }).success).toBe(false);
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
