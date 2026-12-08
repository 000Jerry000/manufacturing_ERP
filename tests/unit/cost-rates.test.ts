import { describe, expect, it } from "vitest";
import { hourlyOverheadOf, materialOverheadOf, workCostOf } from "@/features/cost-rates/rates";
import { costPolicySchema } from "@/features/cost-rates/schema";

const rates = { laborRate: "3333", overheadRate: "1800" };

describe("製造間接費の配賦", () => {
  it("配賦方法ごとに、1 時間あたりの金額を求める", () => {
    expect(hourlyOverheadOf({ overheadMethod: "PROCESS_HOUR", overheadRate: "0" }, rates).toString()).toBe("1800");
    expect(hourlyOverheadOf({ overheadMethod: "COMMON_HOUR", overheadRate: "2100" }, rates).toString()).toBe("2100");
    // 3333 × 45% = 1499.85
    expect(hourlyOverheadOf({ overheadMethod: "LABOR_COST", overheadRate: "45" }, rates).toString()).toBe("1499.85");
    expect(hourlyOverheadOf({ overheadMethod: "MATERIAL_COST", overheadRate: "20" }, rates).toString()).toBe("0");
  });

  it("材料費に対する配賦は、時間によらず材料費から求める", () => {
    expect(materialOverheadOf({ overheadMethod: "MATERIAL_COST", overheadRate: "12.5" }, "10000").toString()).toBe("1250");
    expect(materialOverheadOf({ overheadMethod: "PROCESS_HOUR", overheadRate: "0" }, "10000").toString()).toBe("0");
  });
});

describe("作業の原価", () => {
  it("時間外の分だけ、労務費に割増を加える", () => {
    const cost = (minutes: number, overtimeMinutes: number) =>
      workCostOf({ minutes, overtimeMinutes }, { laborRate: "3000", overheadRate: "1200", overtimePremium: "25" });
    expect(cost(60, 0)).toEqual({ laborCost: "3000", overheadCost: "1200" });
    expect(cost(180, 120)).toEqual({ laborCost: "10500", overheadCost: "3600" });
  });

  it("小数は使わず、銭の位まで正確に四捨五入する", () => {
    // 3333 × 7 / 60 = 388.85、1000 × 7 / 60 = 116.666…
    expect(workCostOf({ minutes: 7, overtimeMinutes: 0 }, { laborRate: "3333", overheadRate: "1000", overtimePremium: "0" })).toEqual(
      { laborCost: "388.85", overheadCost: "116.67" },
    );
  });
});

describe("原価計算の基準の入力", () => {
  const input = {
    effectiveFrom: "2026-12-01",
    laborMethod: "PROCESS",
    overtimePremium: "25",
    overheadMethod: "LABOR_COST",
    overheadRate: "45",
    notes: "",
  };
  it("配賦する方法には値が必要で、工程ごとの単価では使わない", () => {
    expect(costPolicySchema.safeParse({ ...input, overheadRate: "0" }).error?.issues[0]?.path).toEqual(["overheadRate"]);
    expect(costPolicySchema.parse({ ...input, overheadMethod: "PROCESS_HOUR" }).overheadRate).toBe("0");
    expect(costPolicySchema.safeParse({ ...input, overtimePremium: "101" }).success).toBe(false);
  });
});
