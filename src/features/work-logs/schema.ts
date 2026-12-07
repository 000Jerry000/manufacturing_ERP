import { z } from "zod";
import type { DefectType, WorkType } from "@/generated/prisma/enums";
import {
  enumOf,
  integer,
  optionalDecimal,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  versionedId,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const WORK_TYPE_LABELS: Record<WorkType, string> = { SETUP: "段取り", RUN: "加工", REWORK: "手直し" };

export const DEFECT_TYPE_LABELS: Record<DefectType, string> = {
  DIMENSION: "寸法不良",
  APPEARANCE: "外観不良",
  MATERIAL: "材料不良",
  PROCESSING: "加工ミス",
  OTHER: "その他",
};

/** 1 回の作業として記録できる上限(分)。終了の押し忘れを見つけるため */
export const MAX_WORK_MINUTES = 16 * 60;

/** 空欄は 0 とみなす */
const quantity = (label: string) =>
  optionalDecimal({ label, integerDigits: 11, scale: 3 }).transform((value) => value ?? "0");

const resultFields = {
  goodQuantity: quantity("良品数"),
  defectQuantity: quantity("不良数"),
  defectType: z
    .enum(["NONE", ...(Object.keys(DEFECT_TYPE_LABELS) as DefectType[])], "不良の種類を選択してください")
    .transform((value) => (value === "NONE" ? null : value)),
  notes: optionalText(200),
  /** この作業で工程を終える */
  complete: z.enum(["NO", "YES"]).transform((value) => value === "YES"),
};

const requireDefectType = (
  value: { defectQuantity: string; defectType: DefectType | null },
  context: z.RefinementCtx,
) => {
  if (value.defectQuantity !== "0" && !value.defectType) {
    context.addIssue({ code: "custom", path: ["defectType"], message: "不良の種類を選択してください" });
  }
};

export const startWorkSchema = z.object({
  operationId: z.uuid(),
  workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
});

export const finishWorkSchema = versionedId
  .extend({ breakMinutes: integer("休憩時間", MAX_WORK_MINUTES), ...resultFields })
  .superRefine(requireDefectType);

export const workLogSchema = z
  .object({
    operationId: requiredId("製造指示と工程"),
    /** 空欄は、登録する本人を表す */
    employeeId: optionalId,
    workDate: requiredDate("作業日"),
    workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
    minutes: integer("作業時間", MAX_WORK_MINUTES).pipe(z.number().min(1, "1分以上で入力してください")),
    ...resultFields,
  })
  .superRefine(requireDefectType);

export type FinishWorkInput = z.output<typeof finishWorkSchema>;
export type WorkLogFormValues = z.input<typeof workLogSchema>;
export type WorkLogInput = z.output<typeof workLogSchema>;

export const workLogListSchema = z.object({
  q: listParams.text,
  process: listParams.id,
  status: listParams.choice(["ACTIVE", "RUNNING", "CANCELLED", "ALL"], "ACTIVE"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["workDate", "minutes"], "workDate"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type WorkLogListParams = z.output<typeof workLogListSchema>;
