import { describe, expect, it } from "vitest";
import {
  calendarWeeks,
  groupedNumber,
  parseDateText,
  parseMonthText,
  parseTimeText,
  plainNumber,
  slashed,
} from "@/lib/input-text";

const today = "2026-12-08";

describe("日付の入力", () => {
  it.each([
    ["2026/12/8", "2026-12-08"],
    ["2026-12-08", "2026-12-08"],
    ["20261208", "2026-12-08"],
    ["2026年12月8日", "2026-12-08"],
    ["2026/1/5", "2026-01-05"],
    ["1/5", "2026-01-05"],
    ["0105", "2026-01-05"],
    ["２０２７/１/５", "2027-01-05"],
    [" 2028/2/29 ", "2028-02-29"],
  ])("「%s」を %s と読み取る", (text, expected) => {
    expect(parseDateText(text, today)).toBe(expected);
  });

  it.each(["2026/2/29", "2026/13/1", "2026/4/31", "12", "明日", "", "0001/1/1"])("「%s」は日付として扱わない", (text) => {
    expect(parseDateText(text, today)).toBeNull();
  });

  it("表示は斜線で区切り、読み取れなかった文字は残す", () => {
    expect(slashed("2026-12-08")).toBe("2026/12/08");
    expect(slashed("2026-12")).toBe("2026/12");
    expect(slashed("明日")).toBe("明日");
  });

  it("カレンダーは日曜日から始まり、その月のすべての日を含む", () => {
    const weeks = calendarWeeks("2026-12");
    expect(weeks[0]).toEqual(["2026-11-29", "2026-11-30", ...[1, 2, 3, 4, 5].map((day) => `2026-12-0${day}`)]);
    expect(weeks.at(-1)!.at(-1)).toBe("2027-01-02");
    expect(weeks.flat().filter((date) => date.startsWith("2026-12"))).toHaveLength(31);
    // 4 週ちょうどの月と、6 週にまたがる月
    expect(calendarWeeks("2026-02")).toHaveLength(4);
    expect(calendarWeeks("2026-08")).toHaveLength(6);
  });
});

describe("月と時刻の入力", () => {
  it.each([
    ["2026/12", "2026-12"],
    ["202612", "2026-12"],
    ["2026年4月", "2026-04"],
    ["4", "2026-04"],
    ["13", null],
    ["2026/0", null],
  ])("月「%s」", (text, expected) => {
    expect(parseMonthText(text, today)).toBe(expected);
  });

  it.each([
    ["8:30", "08:30"],
    ["830", "08:30"],
    ["1745", "17:45"],
    ["8時", "08:00"],
    ["8時30分", "08:30"],
    ["８：３０", "08:30"],
    ["24:00", null],
    ["12:60", null],
    ["8", null],
  ])("時刻「%s」", (text, expected) => {
    expect(parseTimeText(text)).toBe(expected);
  });
});

describe("数値の入力", () => {
  it("全角と桁区切りを除き、桁の多い数も誤差なく扱う", () => {
    expect(plainNumber("１２，３４５．５")).toBe("12345.5");
    expect(plainNumber("9,007,199,254,740,993.0001")).toBe("9007199254740993.0001");
  });

  it("桁区切りを付け、入力の途中や数値でない文字は変えない", () => {
    expect(groupedNumber("1234567.8901")).toBe("1,234,567.8901");
    expect(groupedNumber("-49500")).toBe("-49,500");
    expect(groupedNumber("999")).toBe("999");
    expect(groupedNumber("12a")).toBe("12a");
    expect(groupedNumber("")).toBe("");
  });
});
