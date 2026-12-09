import { z } from "zod";
import { isoDate, requiredDate, requiredText } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const CALENDAR_TYPE_LABELS = { HOLIDAY: "休業日", WORKING: "出勤日" } as const;

export const calendarDaySchema = z.object({
  from: requiredDate("開始日"),
  /** 空欄なら 1 日だけ */
  to: z.union([z.literal(""), isoDate]),
  type: z.enum(["HOLIDAY", "WORKING"], "区分を選択してください"),
  name: requiredText("名称", 50),
});

export type CalendarDayInput = z.output<typeof calendarDaySchema>;

export const calendarDateSchema = z.object({ date: isoDate });

export const calendarPageSchema = z.object({ year: listParams.text });
