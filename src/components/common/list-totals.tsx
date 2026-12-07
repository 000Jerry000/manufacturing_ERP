import type { ReactNode } from "react";

/** 一覧の上に置く、検索条件に一致するすべての行の合計 */
export function ListTotals({ items }: { items: (readonly [label: string, value: ReactNode] | false)[] }) {
  return (
    <p className="mb-3 text-sm text-muted-foreground">
      表示条件に一致する合計:
      {items
        .filter((item) => !!item)
        .map(([label, value], index) => (
          <span key={label} className="ml-1.5 inline-block">
            {index > 0 && "/ "}
            {label} <strong className="text-foreground tabular-nums">{value}</strong>
          </span>
        ))}
    </p>
  );
}
