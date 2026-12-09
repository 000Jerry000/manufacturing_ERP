import type { ReactNode } from "react";

/** 一覧の件数の横に置く、検索条件に一致するすべての行の合計 */
export function ListTotals({ items }: { items: (readonly [label: string, value: ReactNode] | false)[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-l pl-3 text-muted-foreground">
      {items
        .filter((item) => !!item)
        .map(([label, value]) => (
          <span key={label}>
            {label} <strong className="text-foreground tabular-nums">{value}</strong>
          </span>
        ))}
    </span>
  );
}
