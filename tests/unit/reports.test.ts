import { describe, expect, it } from "vitest";
import {
  fiscalYearStart,
  monthsBetween,
  periodOptions,
  periodParams,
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
    expect(rangeOf("THIS_YEAR", 4, today)).toEqual({ from: "2026-04", to: "2026-12" });
    expect(rangeOf("LAST_YEAR", 4, today)).toEqual({ from: "2025-04", to: "2026-03" });
    expect(rangeOf("RECENT_12", 4, today)).toEqual({ from: "2026-01", to: "2026-12" });
    expect(monthsBetween(rangeOf("RECENT_6", 4, "2026-02-01"))).toEqual([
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
});
