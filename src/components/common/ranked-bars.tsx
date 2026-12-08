import Link from "next/link";
import { cn } from "@/lib/utils";

export type RankedBar = {
  key: string;
  label: string;
  /** 棒の長さ。最も大きい値(または max)を幅いっぱいにする */
  value: number;
  display: string;
  href?: string | null;
  /** 能力を超えた工程など、注意が必要な行 */
  alert?: boolean;
};

/** 名前・棒・数値を 1 行に並べた、横向きの比較。すべての値を表示するため、表を兼ねる */
export function RankedBars({ bars, max, empty }: { bars: RankedBar[]; max?: number; empty: string }) {
  if (bars.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  const longest = Math.max(max ?? 0, ...bars.map((bar) => bar.value), 1);
  return (
    <ul className="@container space-y-2.5 text-[13px]">
      {bars.map((bar) => (
        <li
          key={bar.key}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @md:grid-cols-[11rem_minmax(0,1fr)_7rem]"
        >
          <span className="truncate" title={bar.label}>
            {bar.href ? (
              <Link href={bar.href} className="text-link hover:underline">
                {bar.label}
              </Link>
            ) : (
              bar.label
            )}
          </span>
          <span className="order-last col-span-2 h-2 rounded-r-sm bg-muted @md:order-none @md:col-span-1 @md:h-2.5" aria-hidden>
            <span
              className={cn("block h-full rounded-r-sm", bar.alert ? "bg-destructive" : "bg-chart-1")}
              style={{ width: `${(Math.max(bar.value, 0) / longest) * 100}%` }}
            />
          </span>
          <span className={cn("text-right tabular-nums", bar.alert && "font-bold text-destructive")}>{bar.display}</span>
        </li>
      ))}
    </ul>
  );
}
