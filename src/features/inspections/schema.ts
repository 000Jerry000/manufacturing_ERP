import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import type { InspectionStatus, InspectionType } from "@/generated/prisma/enums";
import {
  decimal,
  enumOf,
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
import { toDecimal } from "@/lib/money";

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
  type: enumOf(DEFECT_TYPE_LABELS, "不良の種類"),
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
    quantity: decimal({ label: "検査数", integerDigits: 11, scale: 3 }),
    notes: optionalText(1000),
    measurements: z.array(measurement).min(1, "検査項目を1つ以上入力してください").max(50),
    defects: z.array(defect).max(20),
  })
  .superRefine((value, context) => {
    if (value.type !== "IN_PROCESS" && !value.warehouseId) {
      context.addIssue({ code: "custom", path: ["warehouseId"], message: "倉庫を選択してください" });
    }
    const hasFailed = value.measurements.some((line) => !judgeMeasurement(line));
    if (hasFailed && value.defects.length === 0 && !value.notes) {
      context.addIssue({
        code: "custom",
        path: ["notes"],
        message: "不合格の項目があります。不合格数を入力するか、合格とする理由を備考に入力してください",
      });
    }
  });

export const updateInspectionSchema = versionedInput(inspectionSchema);

export type InspectionFormValues = z.input<typeof inspectionSchema>;
export type InspectionInput = z.output<typeof inspectionSchema>;

const types = Object.keys(INSPECTION_TYPE_LABELS) as InspectionType[];
const statuses = Object.keys(INSPECTION_STATUS) as InspectionStatus[];

export const inspectionListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", ...types] as ["ALL", ...InspectionType[]], "ALL"),
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...InspectionStatus[]], "ALL"),
  result: listParams.choice(["ALL", "PASSED", "DEFECT"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "inspectionDate"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type InspectionListParams = z.output<typeof inspectionListSchema>;
