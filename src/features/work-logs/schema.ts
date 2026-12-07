import { z } from "zod";
import { MAX_WORK_MINUTES, workTimesOf } from "@/features/work-logs/times";
import type { DefectType, WorkType } from "@/generated/prisma/enums";
import {
  enumOf,
  integer,
  optionalDecimal,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  requiredTime,
  versionedId,
  versionedInput,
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

/** 空欄は 0 とみなす */
const quantity = (label: string) =>
  optionalDecimal({ label, integerDigits: 11, scale: 3 }).transform((value) => value ?? "0");

const quantityFields = {
  goodQuantity: quantity("良品数"),
  defectQuantity: quantity("不良数"),
  defectType: z
    .enum(["NONE", ...(Object.keys(DEFECT_TYPE_LABELS) as DefectType[])], "不良の種類を選択してください")
    .transform((value) => (value === "NONE" ? null : value)),
  notes: optionalText(200),
};

/** この作業で工程を終える */
const complete = z.enum(["NO", "YES"]).transform((value) => value === "YES");

const timeFields = {
  workDate: requiredDate("作業日"),
  startTime: requiredTime("開始時刻"),
  endTime: requiredTime("終了時刻"),
  breakMinutes: integer("休憩時間", MAX_WORK_MINUTES),
};

/** 終了が開始以前の時刻なら翌日とみなすため、長すぎる時間は入力の誤りとして扱う */
const checkTimes = (
  value: { workDate: string; startTime: string; endTime: string; breakMinutes: number },
  context: z.RefinementCtx,
) => {
  const { elapsed, minutes } = workTimesOf(value);
  if (elapsed > MAX_WORK_MINUTES) {
    context.addIssue({
      code: "custom",
      path: ["endTime"],
      message: `開始から${MAX_WORK_MINUTES / 60}時間以内の時刻を入力してください`,
    });
  } else if (minutes < 1) {
    context.addIssue({
      code: "custom",
      path: ["breakMinutes"],
      message: `開始から終了までの時間(${elapsed}分)より短くしてください`,
    });
  }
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
  .extend({ breakMinutes: integer("休憩時間", MAX_WORK_MINUTES), ...quantityFields, complete })
  .superRefine(requireDefectType);

export const workLogSchema = z
  .object({
    operationId: requiredId("製造指示と工程"),
    /** 空欄は、登録する本人を表す */
    employeeId: optionalId,
    workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
    ...timeFields,
    ...quantityFields,
    complete,
  })
  .superRefine(requireDefectType)
  .superRefine(checkTimes);

/** 登録した実績の訂正。工程を間違えたときは、取り消して登録し直す */
export const correctWorkSchema = z
  .object({
    employeeId: requiredId("作業した人"),
    workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
    ...timeFields,
    ...quantityFields,
    reason: z.string().trim().min(1, "訂正の理由を入力してください").max(200, "200文字以内で入力してください"),
  })
  .superRefine(requireDefectType)
  .superRefine(checkTimes);

export const updateWorkSchema = versionedInput(correctWorkSchema);

export type FinishWorkInput = z.output<typeof finishWorkSchema>;
export type WorkLogFormValues = z.input<typeof workLogSchema>;
export type WorkLogInput = z.output<typeof workLogSchema>;
export type CorrectWorkFormValues = z.input<typeof correctWorkSchema>;
export type CorrectWorkInput = z.output<typeof correctWorkSchema>;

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
