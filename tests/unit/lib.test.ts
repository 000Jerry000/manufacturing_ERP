import { describe, expect, it } from "vitest";
import { diffChanges } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { businessToday, endOfBusinessDay, formatDateTime, startOfBusinessDay } from "@/lib/format";
import { userListSchema } from "@/features/users/schema";

describe("CSV", () => {
  it("BOM と CRLF を付け、区切り文字や引用符をエスケープする", () => {
    expect(toCsv(["名称", "数量"], [['5"ボルト,特注', 3]])).toBe('﻿名称,数量\r\n"5""ボルト,特注",3\r\n');
  });

  it("数式として解釈される文字列を無効化する", () => {
    expect(toCsv(["a"], [["=HYPERLINK(1)"], ["@x"], ["-1+1"]])).toBe("﻿a\r\n'=HYPERLINK(1)\r\n'@x\r\n'-1+1\r\n");
  });

  it("数値の負数はそのまま出力する", () => {
    expect(toCsv(["a"], [[-5]])).toBe("﻿a\r\n-5\r\n");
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
