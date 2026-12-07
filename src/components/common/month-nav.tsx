import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { listHref } from "@/components/common/list-controls";
import { Button } from "@/components/ui/button";
import { businessToday } from "@/lib/format";
import { addMonths, monthLabel } from "@/lib/work-calendar";

type MonthNavProps = {
  path: string;
  /** 表示中の月(YYYY-MM) */
  month: string;
  /** 月を変えても引き継ぐ検索条件 */
  params?: Record<string, string | number>;
};

/** 月ごとの画面で、前後の月へ移動する */
export function MonthNav({ path, month, params = {} }: MonthNavProps) {
  const current = businessToday().slice(0, 7);
  const step = (count: 1 | -1) => {
    const target = addMonths(month, count);
    return (
      <Button variant="outline" size="icon-sm" asChild>
        <Link href={listHref(path, params, { month: target })} aria-label={`${monthLabel(target)}を表示`}>
          {count < 0 ? <ChevronLeft /> : <ChevronRight />}
        </Link>
      </Button>
    );
  };
  return (
    <nav aria-label="対象の月" className="flex items-center gap-2">
      {step(-1)}
      <span className="min-w-24 text-center font-bold tabular-nums">{monthLabel(month)}</span>
      {step(1)}
      {month !== current && (
        <Button variant="ghost" size="sm" asChild>
          <Link href={listHref(path, params, { month: current })}>今月</Link>
        </Button>
      )}
    </nav>
  );
}
