import { z } from "zod";
import { integer, masterCode, optionalText, requiredDate, requiredText, requiredTime, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { datesBetween } from "@/lib/work-calendar";

const patternFields = {
  name: requiredText("名前", 50),
  startTime: requiredTime("始業時刻"),
  endTime: requiredTime("終業時刻"),
  breakMinutes: integer("休憩時間", 240),
  sortOrder: integer("表示順", 9999),
};

const checkHours = (
  { startTime, endTime }: { startTime: string; endTime: string },
  context: z.RefinementCtx,
) => {
  if (startTime === endTime) {
    context.addIssue({ code: "custom", path: ["endTime"], message: "始業時刻と違う時刻を入力してください" });
  }
};

export const createPatternSchema = z
  .object({
    code: masterCode(20).pipe(z.string().min(1, "コードを入力してください")),
    ...patternFields,
  })
  .superRefine(checkHours);

export const updatePatternSchema = versionedId.extend(patternFields).superRefine(checkHours);

export type CreatePatternInput = z.output<typeof createPatternSchema>;
export type UpdatePatternInput = z.output<typeof updatePatternSchema>;

const MAX_SHIFT_DAYS = 62;

/** いつもの勤務に戻す。休みにする */
export const SHIFT_USUAL = "USUAL";
export const SHIFT_OFF = "OFF";

export const SHIFT_DAY_LABELS = { WORKING: "稼働日だけ", ALL: "休業日も含めて、すべての日" } as const;

export const setShiftsSchema = z
  .object({
    /** 社員の ID か、「D:部署の ID」 */
    target: z.string().regex(/^(D:)?[0-9a-f-]{36}$/, "社員か部署を選択してください"),
    from: requiredDate("開始日"),
    to: requiredDate("終了日"),
    pattern: z.union([z.literal(SHIFT_USUAL), z.literal(SHIFT_OFF), z.uuid()], "勤務を選択してください"),
    days: z.enum(Object.keys(SHIFT_DAY_LABELS) as [keyof typeof SHIFT_DAY_LABELS]),
    notes: optionalText(100),
  })
  .superRefine(({ from, to }, context) => {
    const message =
      to < from
        ? "開始日以降の日付を入力してください"
        : datesBetween(from, to).length > MAX_SHIFT_DAYS
          ? `${MAX_SHIFT_DAYS}日以内で入力してください`
          : null;
    if (message) context.addIssue({ code: "custom", path: ["to"], message });
  });

export type SetShiftsInput = z.output<typeof setShiftsSchema>;

export const scheduleListSchema = z.object({
  month: listParams.month,
  q: listParams.text,
  department: listParams.id,
});

export type ScheduleListParams = z.output<typeof scheduleListSchema>;
