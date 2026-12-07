import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import { positiveDecimal } from "@/lib/fields";
import { toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { addCalendarDays } from "@/lib/work-calendar";

/** 版の状態。UNUSED は、同じ日から適用する新しい版があり、使う期間がない版 */
export const BOM_VERSION_STATUS = {
  CURRENT: { label: "使用中", tone: "success" },
  FUTURE: { label: "適用前", tone: "info" },
  ENDED: { label: "適用終了", tone: "neutral" },
  UNUSED: { label: "適用なし", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type BomVersionStatus = keyof typeof BOM_VERSION_STATUS;

type Version = { id: string; revision: number; effectiveFrom: Date };

/**
 * 版ごとの適用期間と状態を求める。ある版は、次の適用開始日の前日まで使う。
 * 結果は、適用開始日の新しい順に並べる。
 */
export function withPeriods<T extends Version>(versions: T[], today: string) {
  const sorted = versions.toSorted(
    (a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.revision - b.revision,
  );
  return sorted
    .map((version, index) => {
      const from = toIsoDate(version.effectiveFrom);
      const next = sorted[index + 1];
      const nextFrom = next && toIsoDate(next.effectiveFrom);
      const status: BomVersionStatus =
        nextFrom === from ? "UNUSED" : from > today ? "FUTURE" : nextFrom && nextFrom <= today ? "ENDED" : "CURRENT";
      return { ...version, from, to: nextFrom && status !== "UNUSED" ? addCalendarDays(nextFrom, -1) : null, status };
    })
    .toReversed();
}

export const bomListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  status: listParams.choice(["active", "FUTURE", "NONE", "all"], "active"),
  sort: listParams.choice(["code", "name"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type BomListParams = z.output<typeof bomListSchema>;

const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/** 必要数を計算する条件。版を省くと、基準日に使う版で計算する */
export const bomCalculationSchema = z.object({
  quantity: z.preprocess(
    first,
    positiveDecimal({ label: "製造数", integerDigits: 9, scale: 3 }).catch("1").default("1"),
  ),
  date: listParams.date,
  version: z.preprocess(first, z.coerce.number().int().min(0).max(100_000).catch(0).default(0)),
});

export type BomCalculationParams = z.output<typeof bomCalculationSchema>;
