import { z } from "zod";
import { integer, masterCode, requiredText, versionedId } from "@/lib/fields";

/** 製品と材料の区分、不良の分類。どれも同じ項目を持つ */
const fields = z.object({
  name: requiredText("名前", 50),
  sortOrder: integer("表示順", 9999),
});

export const createCategorySchema = fields.extend({
  // 「ALL」は、一覧の絞り込みで「すべて」を表す
  code: masterCode(20).pipe(
    z.string().min(1, "コードを入力してください").refine((code) => code !== "ALL", "「ALL」はコードに使えません"),
  ),
});
export const updateCategorySchema = fields.extend(versionedId.shape);

export type CreateCategoryInput = z.output<typeof createCategorySchema>;
export type CategoryInput = z.output<typeof fields>;
