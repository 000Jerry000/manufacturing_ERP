import "server-only";
import { fromIsoDate } from "@/lib/format";

/** 一覧のページ指定 */
export const pageOf = ({ page, size }: { page: number; size: number }) => ({
  skip: (page - 1) * size,
  take: size,
});

/** DATE 型の列を期間で絞り込む条件。空欄の側は制限しない */
export function dateRange(from: string, to: string) {
  if (!from && !to) return undefined;
  return { ...(from && { gte: fromIsoDate(from) }), ...(to && { lte: fromIsoDate(to) }) };
}
