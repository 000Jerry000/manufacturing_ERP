import { z } from "zod";

/** 一覧で選んだ行を、まとめて処理するときの入力と結果 */

export const BULK_LIMIT = 100;

export type BulkTarget = { id: string; version: number };

export const bulkTargets = z.object({
  targets: z
    .array(z.object({ id: z.uuid(), version: z.number().int().min(1) }))
    .min(1, "対象を選択してください")
    .max(BULK_LIMIT, `一度に処理できるのは${BULK_LIMIT}件までです`)
    .refine((targets) => new Set(targets.map(({ id }) => id)).size === targets.length, "同じ対象が重複しています"),
});

/** 1 件ずつ処理するので、一部だけが完了することがある */
export type BulkResult = { succeeded: number; failures: { id: string; error: string }[] };
