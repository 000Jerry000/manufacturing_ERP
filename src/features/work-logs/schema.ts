import { z } from "zod";
import { MAX_WORK_MINUTES, workTimesOf } from "@/features/work-logs/times";
import type { WorkType } from "@/generated/prisma/enums";
import {
  enumOf,
  evenIfUnreadable,
  integer,
  optionalDecimal,
  optionalId,
  optionalText,
  plainText,
  requiredDate,
  requiredId,
  requiredTime,
  selectableId,
  versionedId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  SETUP: "段取り",
  RUN: "加工",
  INSPECTION: "検査",
  REWORK: "手直し",
};

/** 空欄は 0 とみなす */
const quantity = (label: string) =>
  optionalDecimal({ label, integerDigits: 11, scale: 3 }).transform((value) => value ?? "0");

const quantityFields = {
  goodQuantity: quantity("良品数"),
  defectQuantity: quantity("不良数"),
  defectCategoryId: selectableId,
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

const requireDefectCategory = (
  value: { defectQuantity: string; defectCategoryId: string | null },
  context: z.RefinementCtx,
) => {
  if (value.defectQuantity !== "0" && !value.defectCategoryId) {
    context.addIssue({ code: "custom", path: ["defectCategoryId"], message: "不良の分類を選択してください" });
  }
};

export const startWorkSchema = z.object({
  operationId: z.uuid(),
  workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
});

export const finishWorkSchema = versionedId
  .extend({ breakMinutes: integer("休憩時間", MAX_WORK_MINUTES), ...quantityFields, complete })
  .superRefine(requireDefectCategory, evenIfUnreadable);

export const workLogSchema = z
  .object({
    operationId: requiredId("指示書と工程"),
    /** 空欄は、登録する本人を表す */
    employeeId: optionalId,
    workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
    ...timeFields,
    ...quantityFields,
    complete,
  })
  .superRefine(requireDefectCategory, evenIfUnreadable)
  .superRefine(checkTimes);

/** 登録した実績の訂正。工程を間違えたときは、取り消して登録し直す */
export const correctWorkSchema = z
  .object({
    employeeId: requiredId("作業した人"),
    workType: enumOf(WORK_TYPE_LABELS, "作業の種類"),
    ...timeFields,
    ...quantityFields,
    reason: plainText.min(1, "訂正の理由を入力してください").max(200, "200文字以内で入力してください"),
  })
  .superRefine(requireDefectCategory, evenIfUnreadable)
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
  department: listParams.id,
  type: listParams.choice(["ALL", ...(Object.keys(WORK_TYPE_LABELS) as WorkType[])], "ALL"),
  status: listParams.choice(["ACTIVE", "RUNNING", "CANCELLED", "ALL"], "ACTIVE"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["workDate", "minutes", "overtimeMinutes"], "workDate"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type WorkLogListParams = z.output<typeof workLogListSchema>;
