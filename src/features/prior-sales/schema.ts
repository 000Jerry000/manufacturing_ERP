import { z } from "zod";
import { decimal, optionalText, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

/** このシステムを使い始める前の、月ごとの売上。前年との比較に使う */
export const priorSaleSchema = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "年月を入力してください"),
  amount: decimal({ label: "売上高", integerDigits: 12, scale: 0 }),
  cost: decimal({ label: "売上原価", integerDigits: 12, scale: 0 }),
  notes: optionalText(200),
});

/** 月は変えられない。登録し直すときは、削除してから登録する */
export const updatePriorSaleSchema = priorSaleSchema.omit({ month: true }).extend(versionedId.shape);

export type PriorSaleInput = z.output<typeof priorSaleSchema>;
export type UpdatePriorSaleInput = z.output<typeof updatePriorSaleSchema>;

export const priorSaleListSchema = z.object({
  year: z.preprocess((value) => (Array.isArray(value) ? value[0] : value), z.string().regex(/^20\d{2}$/).catch("ALL").default("ALL")),
  sort: listParams.choice(["month", "amount"], "month"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PriorSaleListParams = z.output<typeof priorSaleListSchema>;
