import Link from "next/link";
import type { ReactNode } from "react";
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

/** 主要な数字を並べる。リンクがあれば、タイル全体から元のデータへ移動できる */
export function StatTiles({ stats, className }: { stats: (Stat | false | null)[]; className?: string }) {
  return (
    <ul className={cn("mb-5 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4", className)}>
      {stats
        .filter((stat) => !!stat)
        .map((stat) => (
          <li
            key={stat.label}
            className={cn(
              "relative rounded-lg border bg-card px-4 py-3",
              stat.href && "transition-colors hover:border-ring hover:bg-accent/40",
            )}
          >
            <p className="text-xs text-muted-foreground">
              {stat.href ? (
                <Link href={stat.href} className="after:absolute after:inset-0 after:rounded-lg">
                  {stat.label}
                </Link>
              ) : (
                stat.label
              )}
            </p>
            <p className={cn("mt-1 text-2xl font-bold", stat.alert && "text-destructive")}>{stat.value}</p>
            {stat.note && <p className="mt-1 text-xs text-muted-foreground">{stat.note}</p>}
          </li>
        ))}
    </ul>
  );
}
