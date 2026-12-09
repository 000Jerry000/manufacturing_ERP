import { describe, expect, it } from "vitest";
import {
  fiscalYearStart,
  MAX_MONTHS,
  monthsBetween,
  periodOptions,
  periodParams,
  periodQuery,
  rangeLabel,
  rangeOf,
  yearRange,
} from "@/features/reports/period";

describe("集計する期間", () => {
  it("期首月を境に会計年度を分ける", () => {
    expect(fiscalYearStart("2026-04", 4)).toBe("2026-04");
    expect(fiscalYearStart("2027-03", 4)).toBe("2026-04");
    expect(fiscalYearStart("2026-01", 1)).toBe("2026-01");
    expect(yearRange(2026, 4)).toEqual({ from: "2026-04", to: "2027-03" });
    expect(yearRange(2026, 1)).toEqual({ from: "2026-01", to: "2026-12" });
  });

  it("今期は今月まで、前期は 1 年分を集計する", () => {
    const today = "2026-12-07";
    expect(rangeOf({ period: "THIS_YEAR" }, 4, today)).toEqual({ from: "2026-04", to: "2026-12" });
    expect(rangeOf({ period: "LAST_YEAR" }, 4, today)).toEqual({ from: "2025-04", to: "2026-03" });
    expect(rangeOf({ period: "RECENT_12" }, 4, today)).toEqual({ from: "2026-01", to: "2026-12" });
    expect(monthsBetween(rangeOf({ period: "RECENT_6" }, 4, "2026-02-01"))).toEqual([
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("選択肢に期間を示し、不正な指定は直近 12 か月にする", () => {
    expect(rangeLabel({ from: "2026-04", to: "2026-12" })).toBe("2026年4月〜2026年12月");
    expect(periodOptions(4, "2026-12-07").map((option) => option.label)).toContain("前期(2025年4月〜2026年3月)");
    expect(periodParams.parse({ period: "all" }).period).toBe("RECENT_12");
  });

  it("月を指定するときは、前後の逆を直し、先の月と長すぎる期間を切り詰める", () => {
    const custom = (from: string, to: string) =>
      rangeOf({ ...periodParams.parse({ period: "CUSTOM", from, to }), period: "CUSTOM" }, 4, "2026-12-07");
    expect(custom("2026-02", "2026-05")).toEqual({ from: "2026-02", to: "2026-05" });
    expect(custom("2026-05", "2026-02")).toEqual({ from: "2026-02", to: "2026-05" });
    expect(custom("2026-10", "2027-03")).toEqual({ from: "2026-10", to: "2026-12" });
    expect(custom("2027-02", "2027-03")).toEqual({ from: "2026-12", to: "2026-12" });
    expect(custom("2001-01", "2026-12")).toEqual({ from: "2024-01", to: "2026-12" });
    expect(monthsBetween(custom("2001-01", "2026-12"))).toHaveLength(MAX_MONTHS);
    // 片方だけの指定と、月として読めない指定
    expect(custom("2026-08", "")).toEqual({ from: "2026-08", to: "2026-12" });
    expect(custom("", "2026-08")).toEqual({ from: "2026-08", to: "2026-08" });
    expect(custom("2026-13", "あ")).toEqual({ from: "2026-12", to: "2026-12" });
  });

  it("出力や別の画面へのリンクは、同じ期間を引き継ぐ", () => {
    const range = { from: "2026-02", to: "2026-05" };
    expect(periodQuery({ period: "CUSTOM", range })).toBe("period=CUSTOM&from=2026-02&to=2026-05");
    expect(periodQuery({ period: "THIS_YEAR", range })).toBe("period=THIS_YEAR");
  });
});
