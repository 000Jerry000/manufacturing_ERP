import { z } from "zod";
import { optionalText, requiredText } from "@/lib/fields";

const month = z.string("月を選択してください").regex(/^\d{4}-(0[1-9]|1[0-2])$/, "月を選択してください");

export const closeMonthSchema = z.object({ month, notes: optionalText(500) });
export const reopenMonthSchema = z.object({ month, reason: requiredText("解除の理由", 500) });

export type CloseMonthInput = z.output<typeof closeMonthSchema>;
export type ReopenMonthInput = z.output<typeof reopenMonthSchema>;
