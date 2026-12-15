import { z } from "zod";
import {
  decimal,
  integer,
  masterCode,
  optionalDecimal,
  optionalId,
  optionalText,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const PROCESS_TYPE_LABELS = { INTERNAL: "社内", OUTSOURCED: "外注" } as const;

const rate = (label: string) => decimal({ label, integerDigits: 8, scale: 2 });

const fields = z.object({
  name: requiredText("工程名", 50),
  type: z.enum(["INTERNAL", "OUTSOURCED"], "区分を選択してください"),
  supplierId: optionalId,
  quoteRate: optionalDecimal({ label: "見積の時間単価", integerDigits: 8, scale: 2 })
    .transform((value) => value ?? "0")
    .default("0"),
  dailyCapacityMinutes: integer("1日の能力", 100_000).pipe(
    z.number().min(1, "1以上で入力してください"),
  ),
  sortOrder: integer("表示順", 9999),
  notes: optionalText(1000),
});

/** 時間単価は、適用する日ごとに原価の画面で登録する。ここで入力するのは、最初の単価だけ */
export const createProcessSchema = fields.extend({
  code: masterCode(20),
  laborRate: rate("労務費の単価"),
  overheadRate: rate("経費の単価"),
});
export const updateProcessSchema = versionedInput(fields);

export type ProcessFormValues = z.input<typeof createProcessSchema>;
export type CreateProcessInput = z.output<typeof createProcessSchema>;
export type ProcessInput = z.output<typeof fields>;

export const processListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["sortOrder", "code"], "sortOrder"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProcessListParams = z.output<typeof processListSchema>;
