import { z } from "zod";
import { requiredDate, requiredText } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const CALENDAR_TYPE_LABELS = { HOLIDAY: "休業日", WORKING: "出勤日" } as const;

export const calendarDaySchema = z.object({
  from: requiredDate("開始日"),
  /** 空欄なら 1 日だけ */
  to: z.union([z.literal(""), z.iso.date("日付の形式で入力してください")]),
  type: z.enum(["HOLIDAY", "WORKING"], "区分を選択してください"),
  name: requiredText("名称", 50),
});

export type CalendarDayInput = z.output<typeof calendarDaySchema>;

export const calendarDateSchema = z.object({ date: z.iso.date() });

export const calendarPageSchema = z.object({ year: listParams.text });
