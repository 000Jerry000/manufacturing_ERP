import { z } from "zod";
import type { LaborRateMethod, OverheadMethod } from "@/generated/prisma/enums";
import { decimal, enumOf, idInput, optionalText, positiveDecimal, requiredDate, requiredId } from "@/lib/fields";
import { formatDate, toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { toDecimal } from "@/lib/money";

export const LABOR_METHOD_LABELS: Record<LaborRateMethod, string> = {
  PROCESS: "工程ごとの時間単価",
  EMPLOYEE: "社員ごとの時間単価",
};

export const OVERHEAD_METHOD_LABELS: Record<OverheadMethod, string> = {
  PROCESS_HOUR: "工程ごとの時間単価 × 作業時間",
  COMMON_HOUR: "全工程に共通の時間単価 × 作業時間",
  LABOR_COST: "直接労務費 × 配賦率",
  MATERIAL_COST: "直接材料費 × 配賦率",
};

/** 配賦の値の単位。工程ごとの単価では、共通の値を使わない */
export const OVERHEAD_RATE_UNITS: Record<OverheadMethod, string> = {
  PROCESS_HOUR: "",
  COMMON_HOUR: "円/時",
  LABOR_COST: "%",
  MATERIAL_COST: "%",
};

/** 最初に登録した基準と単価の適用開始日。それより前の日付でも原価を計算できるよう、十分に古い日にする */
export const INITIAL_DATE = "2000-01-01";

export const effectiveFromLabel = (value: Date) => (toIsoDate(value) === INITIAL_DATE ? "最初から" : formatDate(value));

const rate = (label: string) => ({ label, integerDigits: 8, scale: 2 });
const effectiveFrom = requiredDate("適用開始日");
const notes = optionalText(200);

export const costPolicySchema = z
  .object({
    effectiveFrom,
    laborMethod: enumOf(LABOR_METHOD_LABELS, "労務費の計算方法"),
    overtimePremium: decimal({ label: "時間外の割増率", integerDigits: 3, scale: 2 }).refine(
      (value) => toDecimal(value).lte(100),
      "100以下で入力してください",
    ),
    overheadMethod: enumOf(OVERHEAD_METHOD_LABELS, "製造間接費の配賦方法"),
    overheadRate: decimal(rate("配賦の単価・率")),
    notes: optionalText(500),
  })
  .superRefine(({ overheadMethod, overheadRate }, context) => {
    if (overheadMethod !== "PROCESS_HOUR" && overheadRate === "0") {
      context.addIssue({ code: "custom", path: ["overheadRate"], message: "0より大きい数値を入力してください" });
    }
  })
  .transform((value) => (value.overheadMethod === "PROCESS_HOUR" ? { ...value, overheadRate: "0" } : value));

export const processRateSchema = z.object({
  processId: requiredId("工程"),
  effectiveFrom,
  laborRate: decimal(rate("労務費の単価")),
  overheadRate: decimal(rate("経費の単価")),
  notes,
});

export const employeeRateSchema = z.object({
  employeeId: requiredId("社員"),
  effectiveFrom,
  hourlyRate: positiveDecimal(rate("時間単価")),
  notes,
});

export const removeRateSchema = idInput;

export type CostPolicyInput = z.output<typeof costPolicySchema>;
export type ProcessRateInput = z.output<typeof processRateSchema>;
export type EmployeeRateInput = z.output<typeof employeeRateSchema>;

export const RATE_KIND_LABELS = { PROCESS: "工程", EMPLOYEE: "社員" } as const;

export const rateHistorySchema = z.object({
  q: listParams.text,
  kind: listParams.choice(["ALL", "PROCESS", "EMPLOYEE"], "ALL"),
  sort: listParams.choice(["effectiveFrom", "code"], "effectiveFrom"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type RateHistoryParams = z.output<typeof rateHistorySchema>;
