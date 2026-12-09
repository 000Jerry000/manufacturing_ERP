import { describe, expect, it } from "vitest";
import { standardSchema } from "@/features/inspection-standards/schema";
import { judgeInspection } from "@/features/inspections/schema";

describe("検査の判定", () => {
  const judge = (quantity: string, defectQuantity: string, allowedDefectRate = "0", ...passed: boolean[]) =>
    judgeInspection({ quantity, defectQuantity, allowedDefectRate, measurements: passed.map((isPassed) => ({ isPassed })) });

  it("不良率が基準以下で、すべての項目が規格に入っていれば合格", () => {
    expect(judge("100", "0", "0", true, true)).toBe("PASSED");
    expect(judge("100", "1", "0", true)).toBe("FAILED");
    expect(judge("100", "2", "2", true)).toBe("PASSED");
    expect(judge("99", "2", "2", true), "2.02% は、2% を超えている").toBe("FAILED");
  });

  it("不良を出さずに規格を外れた項目を認めるものは、特別採用", () => {
    expect(judge("10", "0", "0", true, false)).toBe("SPECIAL");
    expect(judge("10", "1", "20", true, false)).toBe("FAILED");
  });

  it("良品が残っていない検査は不合格", () => {
    expect(judge("0", "0", "0", true)).toBe("FAILED");
  });
});

describe("検査基準の入力", () => {
  const item = { name: "外径", method: "", lowerLimit: "9.98", upperLimit: "10.02", unit: "mm", criteria: "" };
  const input = {
    itemId: "019b0000-0000-7000-8000-000000000001",
    type: "IN_PROCESS",
    processId: "019b0000-0000-7000-8000-000000000002",
    sampling: "SAMPLE",
    sampleSize: "3",
    allowedDefectRate: "0",
    notes: "",
    items: [item],
  };
  const paths = (values: object) =>
    standardSchema.safeParse({ ...input, ...values }).error?.issues.map((issue) => issue.path.join(".")) ?? [];

  it("検査の種類ごとに必要な項目を確かめる", () => {
    expect(paths({})).toEqual([]);
    expect(paths({ processId: "" })).toEqual(["processId"]);
    expect(paths({ sampleSize: "" })).toEqual(["sampleSize"]);
    expect(paths({ type: "FINAL" })).toEqual(["sampling"]);
    expect(standardSchema.parse({ ...input, type: "FINAL", sampling: "ALL" })).toMatchObject({ processId: null, sampleSize: null });
  });

  it("項目には、規格か合格の基準が必要で、同じ名前は使えない", () => {
    expect(paths({ items: [] })).toEqual(["items"]);
    expect(paths({ items: [{ ...item, lowerLimit: "10.03" }] })).toEqual(["items.0.upperLimit"]);
    expect(paths({ items: [{ ...item, unit: "" }] })).toEqual(["items.0.unit"]);
    expect(paths({ items: [{ ...item, lowerLimit: "", upperLimit: "" }] })).toEqual(["items.0.criteria"]);
    expect(paths({ items: [item, item] })).toEqual(["items.1.name"]);
  });
});
