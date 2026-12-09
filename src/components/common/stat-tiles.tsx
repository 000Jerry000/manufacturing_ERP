import { ChevronRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Stat = {
  label: string;
  value: ReactNode;
  /** 前の期間との比較や内訳 */
  note?: ReactNode;
  /** 数字の元になったデータの画面 */
  href?: string;
  /** 対応が必要な数字を目立たせる */
  alert?: boolean;
};

/** 最後の段に空きができにくい列の数。広い場所では、5 つずつ並べることもできる */
function columnsOf(count: number) {
  const normal = count % 3 === 0 && count % 4 !== 0 ? 3 : Math.min(count, 4);
  return { "--tiles": normal, "--tiles-wide": count % 5 === 0 ? 5 : normal } as CSSProperties;
}

/** 主要な数字を並べる。リンクがあれば、タイル全体から元のデータへ移動できる */
export function StatTiles({ stats, className }: { stats: (Stat | false | null)[]; className?: string }) {
  const tiles = stats.filter((stat) => !!stat);
  return (
    <div className={cn("@container mb-4", className)}>
      <ul
        style={columnsOf(tiles.length)}
        className="grid grid-cols-2 gap-2 sm:gap-3 @min-[44rem]:grid-cols-[repeat(var(--tiles),minmax(0,1fr))] @min-[64rem]:grid-cols-[repeat(var(--tiles-wide),minmax(0,1fr))]"
      >
        {tiles.map((stat) => (
          <li
            key={stat.label}
            className={cn(
              "group relative min-w-0 rounded-lg border bg-card px-3.5 py-2.5 shadow-panel",
              stat.href && "transition-colors hover:border-control-hover hover:bg-row-hover",
            )}
          >
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              {stat.alert && <TriangleAlert className="size-3.5 shrink-0 text-destructive" aria-label="対応が必要" />}
              {stat.href ? (
                <>
                  <Link
                    href={stat.href}
                    className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/40"
                  >
                    {stat.label}
                  </Link>
                  <ChevronRight
                    className="ml-auto size-3.5 shrink-0 opacity-50 group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </>
              ) : (
                stat.label
              )}
            </p>
            <p
              className={cn(
                "mt-0.5 text-lg leading-7 font-bold break-words tabular-nums sm:text-[22px] sm:leading-8",
                stat.alert && "text-destructive",
              )}
            >
              {stat.value}
            </p>
            {stat.note && <p className="text-xs leading-4 text-muted-foreground tabular-nums">{stat.note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
