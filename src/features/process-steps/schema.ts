import { z } from "zod";
import { integer, optionalDecimal, optionalId, optionalText, requiredId } from "@/lib/fields";

/**
 * 見積の計算と指示書で共通に使う、工程の入力。
 * 見積では時間単価を、指示書では担当者を使う。社内と外注は、工程マスタの区分に関わらず、伝票ごとに選べる。
 */

export const STEP_TYPE_LABELS = {
  INTERNAL: "社内",
  OUTSOURCED: "外注",
} as const;
export type StepType = keyof typeof STEP_TYPE_LABELS;

const number = (label: string, integerDigits: number, scale: number) =>
  optionalDecimal({ label, integerDigits, scale }).transform((value) => value ?? "0");

export const stepFields = {
  processId: requiredId("工程"),
  type: z.enum(["INTERNAL", "OUTSOURCED"], "社内か外注かを選択してください"),
  supplierId: optionalId,
  setupMinutes: number("段取り時間", 7, 1),
  runMinutes: number("加工時間", 7, 3),
  hourlyRate: number("時間単価", 8, 2),
  outsourceUnitPrice: number("外注単価", 12, 2),
  outsourceDays: z
    .string()
    .transform((value) => value || "0")
    .pipe(integer("外注日数", 365)),
  assigneeId: optionalId,
  notes: optionalText(200),
};

export const processStepSchema = z
  .object(stepFields)
  // 使わないほうの値は、区分を切り替えたときに入力が残っていても保存しない
  .transform(({ type, ...step }) =>
    type === "OUTSOURCED"
      ? {
          ...step,
          isOutsourced: true,
          setupMinutes: "0",
          runMinutes: "0",
          hourlyRate: "0",
          assigneeId: null,
        }
      : {
          ...step,
          isOutsourced: false,
          supplierId: null,
          outsourceUnitPrice: "0",
          outsourceDays: 0,
        },
  );

export const processStepsSchema = z.array(processStepSchema).max(50, "50工程以内で登録してください");

export type StepValues = z.input<typeof processStepSchema>;
export type StepInput = z.output<typeof processStepSchema>;

export const EMPTY_STEP: StepValues = {
  processId: "",
  type: "INTERNAL",
  supplierId: "",
  setupMinutes: "",
  runMinutes: "",
  hourlyRate: "",
  outsourceUnitPrice: "",
  outsourceDays: "",
  assigneeId: "",
  notes: "",
};

/** 工程の選択肢。選んだときに、区分と外注先、見積の時間単価を行に書き込む */
export type ProcessOption = {
  id: string;
  name: string;
  isOutsourced: boolean;
  supplier: { id: string; code: string; name: string } | null;
  quoteRate: string;
};

export const defaultsOf = (process: ProcessOption): Pick<StepValues, "type" | "supplierId" | "hourlyRate"> => ({
  type: process.isOutsourced ? "OUTSOURCED" : "INTERNAL",
  supplierId: process.supplier?.id ?? "",
  hourlyRate: process.quoteRate,
});
