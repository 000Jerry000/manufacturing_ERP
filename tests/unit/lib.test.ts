import { describe, expect, it } from "vitest";
import { diffChanges } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { businessToday, endOfBusinessDay, formatDateTime, startOfBusinessDay } from "@/lib/format";
import { closingPeriodPaidIn, latestClosingDate, nextClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { distribute, enteredYen } from "@/features/payments/schema";
import { userListSchema } from "@/features/users/schema";
import { toDecimal } from "@/lib/money";
import { addCalendarDays } from "@/lib/work-calendar";

describe("CSV", () => {
  it("BOM と CRLF を付け、区切り文字や引用符をエスケープする", () => {
    expect(toCsv(["名称", "数量"], [['5"ボルト,特注', 3]])).toBe('﻿名称,数量\r\n"5""ボルト,特注",3\r\n');
  });

  it("数式として解釈される文字列を無効化する", () => {
    expect(toCsv(["a"], [["=HYPERLINK(1)"], ["@x"], ["-1+1"]])).toBe("﻿a\r\n'=HYPERLINK(1)\r\n'@x\r\n'-1+1\r\n");
  });

  it("数値の負数はそのまま出力する", () => {
    expect(toCsv(["a"], [[-5]])).toBe("﻿a\r\n-5\r\n");
    expect(toCsv(["a"], [["-0.1%"], ["-1%+1"]])).toBe("﻿a\r\n-0.1%\r\n'-1%+1\r\n");
  });
});

describe("業務日付", () => {
  it("UTC で前日でも、日本時間の日付で扱う", () => {
    const instant = new Date("2026-12-06T15:00:00Z");
    expect(businessToday(instant)).toBe("2026-12-07");
    expect(formatDateTime(instant)).toBe("2026/12/07 00:00");
    expect(startOfBusinessDay("2026-12-07")).toEqual(instant);
    expect(endOfBusinessDay("2026-12-07")).toEqual(new Date("2026-12-07T15:00:00Z"));
  });
});

describe("変更内容の抽出", () => {
  it("変わった項目だけを表示名で返し、対象外の項目は含めない", () => {
    const changes = diffChanges(
      { name: "旧", phone: "1", secret: "a" },
      { name: "新", phone: "1", secret: "b" },
      { name: "名称", phone: "電話" },
    );
    expect(changes).toEqual({ 名称: { before: "旧", after: "新" } });
  });
});

describe("一覧の URL パラメーター", () => {
  it("不正な値は既定値に置き換える", () => {
    const params = userListSchema.parse({ page: "-3", size: "9999", sort: "password", dir: "x", role: ["SALES", "HR"] });
    expect(params).toEqual({ q: "", role: "SALES", status: "all", sort: "nameKana", dir: "asc", page: 1, size: 20 });
  });
});

describe("締日と支払期限", () => {
  it("締日は、その日までに迎えた最後の日になる", () => {
    expect(latestClosingDate("2026-12-07", 31)).toBe("2026-11-30");
    expect(latestClosingDate("2026-12-31", 31)).toBe("2026-12-31");
    expect(latestClosingDate("2026-12-20", 20)).toBe("2026-12-20");
    expect(latestClosingDate("2027-01-19", 20)).toBe("2026-12-20");
    expect(latestClosingDate("2028-03-01", 31)).toBe("2028-02-29");
    expect(nextClosingDate("2026-12-07", 31)).toBe("2026-12-31");
    expect(nextClosingDate("2026-12-20", 20)).toBe("2026-12-20");
    expect(nextClosingDate("2026-12-21", 20)).toBe("2027-01-20");
    expect(nextClosingDate("2027-02-01", 31)).toBe("2027-02-28");
  });

  it("支払期限は、年をまたいでも月末に合わせる", () => {
    const terms = { closingDay: 31, paymentMonthOffset: 2, paymentDay: 31 };
    expect(paymentDueDate("2026-12-31", terms)).toBe("2027-02-28");
    expect(paymentDueDate("2026-11-20", { closingDay: 20, paymentMonthOffset: 1, paymentDay: 10 })).toBe("2026-12-10");
    expect(paymentDueDate("2026-11-15", { closingDay: 15, paymentMonthOffset: 0, paymentDay: 31 })).toBe("2026-11-30");
  });

  it("支払う月から、締めの期間と支払日を求める", () => {
    // 末日締め 翌月末日払い
    expect(closingPeriodPaidIn("2027-01", { closingDay: 31, paymentMonthOffset: 1, paymentDay: 31 })).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
      dueDate: "2027-01-31",
    });
    // 20 日締め 翌々月 10 日払い。短い月でも、前の締めの期間とすき間も重なりもない
    expect(closingPeriodPaidIn("2027-04", { closingDay: 20, paymentMonthOffset: 2, paymentDay: 10 })).toEqual({
      from: "2027-01-21",
      to: "2027-02-20",
      dueDate: "2027-04-10",
    });
    const terms = { closingDay: 31, paymentMonthOffset: 1, paymentDay: 31 };
    const months = ["2027-02", "2027-03", "2027-04", "2027-05"].map((month) => closingPeriodPaidIn(month, terms));
    for (const [index, period] of months.entries()) {
      if (index > 0) expect(addCalendarDays(months[index - 1]!.to, 1)).toBe(period.from);
      expect(paymentDueDate(period.to, terms)).toBe(period.dueDate);
    }
  });
});

describe("入金の割り当て", () => {
  it("支払期限の早い請求から順に充て、足りない請求は空欄にする", () => {
    expect(distribute(toDecimal("15000"), ["10000", "8000", "3000"])).toEqual(["10000", "5000", ""]);
    expect(distribute(toDecimal("30000"), ["10000", "8000"])).toEqual(["10000", "8000"]);
    expect(distribute(toDecimal("0"), ["10000"])).toEqual([""]);
  });

  it("入力の途中や、桁区切り・全角の数字も合計できる", () => {
    expect(["1,200", "１２００", "", "-", "12a"].map((value) => enteredYen(value).toString())).toEqual([
      "1200",
      "1200",
      "0",
      "0",
      "0",
    ]);
  });
});
