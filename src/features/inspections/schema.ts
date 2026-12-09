import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { InspectionResult, InspectionStatus, InspectionType, RejectDisposition } from "@/generated/prisma/enums";
import {
  decimal,
  enumOf,
  evenIfUnreadable,
  optionalDecimal,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { type DecimalInput, percentOf, toDecimal } from "@/lib/money";

export const INSPECTION_TYPE_LABELS: Record<InspectionType, string> = {
  RECEIVING: "受入検査",
  IN_PROCESS: "工程内検査",
  FINAL: "最終検査",
};

export const INSPECTION_STATUS: Record<InspectionStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "承認済", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

/** ロット全体の判定。特別採用は、規格を外れた項目があっても、理由を残してそのまま使うもの */
export const INSPECTION_RESULT: Record<InspectionResult, { label: string; tone: StatusTone }> = {
  PASSED: { label: "合格", tone: "success" },
  SPECIAL: { label: "特別採用", tone: "warning" },
  FAILED: { label: "不合格", tone: "danger" },
};

/** 受入検査で不合格にした品物の扱い */
export const REJECT_DISPOSITION_LABELS: Record<RejectDisposition, string> = {
  RETURN_REPLACE: "仕入先へ返品し、代替品を受け取る",
  RETURN_REFUND: "仕入先へ返品し、代金を引いてもらう",
  SCRAP: "社内で廃棄する",
};

/** 受入検査で、在庫から除く範囲 */
export const REJECT_SCOPE_LABELS = {
  DEFECTS: "不合格数だけを除く(選別した場合)",
  LOT: "ロット全体を不合格にする",
} as const;

type Outcome = {
  quantity: DecimalInput;
  defectQuantity: DecimalInput;
  /** 合格とする不良率の上限(%) */
  allowedDefectRate: DecimalInput;
  measurements: { isPassed: boolean }[];
};

/** 不良率が基準以下で、すべての項目が規格に入っていれば合格にする。良品が 1 つも残っていない検査は不合格にする */
export function judgeInspection({ quantity, defectQuantity, allowedDefectRate, measurements }: Outcome): InspectionResult {
  const hasDefect = !toDecimal(defectQuantity).isZero();
  const rate = percentOf(defectQuantity, quantity);
  if (!rate || rate.gt(toDecimal(allowedDefectRate))) return "FAILED";
  if (measurements.every((line) => line.isPassed)) return "PASSED";
  return hasDefect ? "FAILED" : "SPECIAL";
}

const dimension = (label: string) => optionalDecimal({ label, integerDigits: 8, scale: 4 });

/** 規格と測定値があれば数値で判定し、なければ入力した判定を使う */
export function judgeMeasurement(line: {
  lowerLimit: string | null;
  upperLimit: string | null;
  measuredValue: string | null;
  judgement: "PASS" | "FAIL";
}): boolean {
  const { lowerLimit, upperLimit, measuredValue } = line;
  if (measuredValue === null || (lowerLimit === null && upperLimit === null)) return line.judgement === "PASS";
  const value = toDecimal(measuredValue);
  return (
    (lowerLimit === null || value.gte(toDecimal(lowerLimit))) &&
    (upperLimit === null || value.lte(toDecimal(upperLimit)))
  );
}

const measurement = z
  .object({
    /** 検査基準の項目。検査のときに加えた項目では空にする */
    standardItemId: optionalId,
    name: requiredText("検査項目", 50),
    lowerLimit: dimension("下限"),
    upperLimit: dimension("上限"),
    unit: optionalText(10),
    measuredValue: dimension("測定値"),
    judgement: z.enum(["PASS", "FAIL"], "判定を選択してください"),
    notes: optionalText(100),
  })
  .superRefine((value, context) => {
    const { lowerLimit, upperLimit, measuredValue } = value;
    if (lowerLimit !== null && upperLimit !== null && toDecimal(lowerLimit).gt(toDecimal(upperLimit))) {
      context.addIssue({ code: "custom", path: ["upperLimit"], message: "下限以上で入力してください" });
    }
    if ((lowerLimit !== null || upperLimit !== null) && measuredValue === null) {
      context.addIssue({ code: "custom", path: ["measuredValue"], message: "測定値を入力してください" });
    }
  });

const defect = z.object({
  defectCategoryId: requiredId("不良の分類"),
  quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
  notes: optionalText(200),
});

export const inspectionSchema = z
  .object({
    type: enumOf(INSPECTION_TYPE_LABELS, "検査の種類"),
    /** 検査の対象。種類によって、入荷の明細・工程・製造指示のいずれかの ID になる */
    targetId: z.uuid(),
    /** 最終検査では完成品の入庫先、受入検査では不合格品を除く倉庫。工程内検査では使わない */
    warehouseId: optionalId,
    inspectionDate: requiredDate("検査日"),
    inspectorId: requiredId("検査した人"),
    /** 画面を開いたときの検査基準。開いたあとに改訂されていないかを確かめる */
    standardId: optionalId,
    quantity: decimal({ label: "検査数", integerDigits: 11, scale: 3 }),
    notes: optionalText(1000),
    measurements: z.array(measurement).min(1, "検査項目を1つ以上入力してください").max(50),
    defects: z.array(defect).max(20),
    /** 受入検査だけで使う。抜き取りで不合格になったロットを、全数不合格にするか */
    rejectScope: enumOf(REJECT_SCOPE_LABELS, "不合格の範囲").default("DEFECTS"),
    /** 受入検査だけで使う。在庫から除く品物があるときに選ぶ */
    disposition: z
      .union([z.literal(""), enumOf(REJECT_DISPOSITION_LABELS, "不合格品の扱い")], "不合格品の扱いを選択してください")
      .optional()
      .transform((value) => value || null),
  })
  .superRefine((value, context) => {
    if (value.type !== "IN_PROCESS" && !value.warehouseId) {
      context.addIssue({ code: "custom", path: ["warehouseId"], message: "倉庫を選択してください" });
    }
  }, evenIfUnreadable)
  .superRefine((value, context) => {
    const hasFailed = value.measurements.some((line) => !judgeMeasurement(line));
    if (hasFailed && value.defects.length === 0 && !value.notes) {
      context.addIssue({
        code: "custom",
        path: ["notes"],
        message: "不合格の項目があります。不合格数を入力するか、特別採用とする理由を備考に入力してください",
      });
    }
  });

export const updateInspectionSchema = versionedInput(inspectionSchema);

export type InspectionFormValues = z.input<typeof inspectionSchema>;
export type InspectionInput = z.output<typeof inspectionSchema>;

const types = Object.keys(INSPECTION_TYPE_LABELS) as InspectionType[];
const statuses = Object.keys(INSPECTION_STATUS) as InspectionStatus[];
const results = Object.keys(INSPECTION_RESULT) as InspectionResult[];
const typeParam = listParams.choice(["ALL", ...types] as ["ALL", ...InspectionType[]], "ALL");

export const inspectionListSchema = z.object({
  q: listParams.text,
  type: typeParam,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...InspectionStatus[]], "ALL"),
  result: listParams.choice(["ALL", ...results] as ["ALL", ...InspectionResult[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "inspectionDate"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type InspectionListParams = z.output<typeof inspectionListSchema>;

export const JUDGEMENT_LABELS = { PASS: "合格", FAIL: "不合格" } as const;

/** 測定の記録。検査項目ごとに 1 行で探す */
export const measurementListSchema = z.object({
  q: listParams.text,
  name: listParams.text,
  type: typeParam,
  judgement: listParams.choice(["ALL", "PASS", "FAIL"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["inspectionDate", "number", "item", "name"], "inspectionDate"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type MeasurementListParams = z.output<typeof measurementListSchema>;
