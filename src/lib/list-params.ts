import { z } from "zod";
import { isoDate, plainText } from "@/lib/fields";
import { businessToday } from "@/lib/format";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export const PAGE_SIZES = [20, 50, 100] as const;

const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/** 一覧画面の URL パラメーター(不正な値は既定値に置き換え、エラーにはしない) */
export const listParams = {
  text: z.preprocess(first, plainText.max(100).catch("").default("")),
  page: z.preprocess(first, z.coerce.number().int().min(1).max(100_000).catch(1).default(1)),
  size: z.preprocess(
    first,
    z.coerce
      .number()
      .refine((value) => (PAGE_SIZES as readonly number[]).includes(value))
      .catch(PAGE_SIZES[0])
      .default(PAGE_SIZES[0]),
  ),
  date: z.preprocess(first, isoDate.or(z.literal("")).catch("").default("")),
  /** 「YYYY-MM」。指定がなければ今月 */
  month: z.preprocess(
    first,
    z
      .string()
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
      .catch(() => businessToday().slice(0, 7))
      .default(() => businessToday().slice(0, 7)),
  ),
  /** 区分などのコード。「ALL」は絞り込みなし */
  code: z.preprocess(first, z.string().regex(/^[A-Z0-9._-]{1,30}$/).catch("ALL").default("ALL")),
  /** 関連データの ID。「ALL」は絞り込みなし */
  id: z.preprocess(first, z.uuid().or(z.literal("ALL")).catch("ALL").default("ALL")),
  direction: (fallback: "asc" | "desc") =>
    z.preprocess(first, z.enum(["asc", "desc"]).catch(fallback).default(fallback)),
  choice: <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
    z.preprocess(
      first,
      z
        .enum(values)
        .catch(fallback as never)
        .default(fallback as never),
    ),
};

/** Route Handler 側でも同じスキーマを使えるよう、URL から読み取る */
export function searchParamsOf(request: Request): RawSearchParams {
  return Object.fromEntries(new URL(request.url).searchParams);
}
