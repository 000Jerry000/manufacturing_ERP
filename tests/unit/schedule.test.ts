import { describe, expect, it } from "vitest";
import { scheduleBackward, scheduleForward, stepDays } from "@/features/production/schedule";
import { WorkCalendar, datesBetween } from "@/lib/work-calendar";

// 2026年12月29日(火)から1月3日(日)は休業、12月26日(土)は出勤
const calendar = new WorkCalendar(
  new Map([...datesBetween("2026-12-29", "2027-01-03").map((date) => [date, false] as const), ["2026-12-26", true]]),
);

describe("WorkCalendar", () => {
  it("土日と休業日を除き、出勤日に指定した土曜は含める", () => {
    expect(calendar.isWorking("2026-12-25")).toBe(true);
    expect(calendar.isWorking("2026-12-26")).toBe(true);
    expect(calendar.isWorking("2026-12-27")).toBe(false);
    expect(calendar.isWorking("2026-12-29")).toBe(false);
  });

  it("稼働日で前後に動かす", () => {
    expect(calendar.shift("2026-12-25", 1)).toBe("2026-12-26");
    expect(calendar.shift("2026-12-25", 3)).toBe("2027-01-04");
    expect(calendar.shift("2027-01-04", -1)).toBe("2026-12-28");
    // 休みの日からは、進む向きの稼働日を起点にする
    expect(calendar.shift("2026-12-30", 0)).toBe("2027-01-04");
    expect(calendar.shift("2026-12-30", -1)).toBe("2026-12-26");
  });
});

describe("日程計算", () => {
  it("工程の日数は、予定時間と 1 日の能力から求める", () => {
    const step = { dailyCapacityMinutes: 480, isOutsourced: false, outsourceDays: 0 };
    expect(stepDays({ ...step, plannedMinutes: 0 })).toBe(1);
    expect(stepDays({ ...step, plannedMinutes: 480 })).toBe(1);
    expect(stepDays({ ...step, plannedMinutes: 481 })).toBe(2);
    expect(stepDays({ ...step, plannedMinutes: 9999, isOutsourced: true, outsourceDays: 3 })).toBe(3);
  });

  it("納期から逆算し、休みをまたぐ", () => {
    expect(scheduleBackward([1, 2, 1], "2027-01-04", calendar)).toEqual([
      { plannedDays: 1, plannedStart: "2026-12-25", plannedEnd: "2026-12-25" },
      { plannedDays: 2, plannedStart: "2026-12-26", plannedEnd: "2026-12-28" },
      { plannedDays: 1, plannedStart: "2027-01-04", plannedEnd: "2027-01-04" },
    ]);
  });

  it("開始日から割り付けた結果は、逆算した結果と一致する", () => {
    const days = [1, 2, 1];
    expect(scheduleForward(days, "2026-12-25", calendar)).toEqual(scheduleBackward(days, "2027-01-04", calendar));
  });
});
