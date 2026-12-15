import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type DetailCardProps = {
  title: string;
  /** 見出しの右に置く状態表示や操作 */
  aside?: ReactNode;
  /** この内容に当てはまらない項目は false にすると、行ごと省く */
  items: readonly (readonly [label: string, value: ReactNode] | false)[];
};

/** 「項目名: 値」を並べた詳細表示。空の値は「–」で示す */
export function DetailCard({ title, aside, items }: DetailCardProps) {
  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        {aside}
      </CardHeader>
      <CardContent>
        <dl className="divide-y text-[13px] leading-5">
          {items.filter((item) => !!item).map(([label, value]) => (
            <div key={label} className="grid grid-cols-[8.5rem_1fr] gap-3 py-2 first:pt-0 last:pb-0 max-sm:grid-cols-[7rem_1fr]">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words whitespace-pre-wrap tabular-nums">{value || "–"}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/** 参照権限がある場合だけリンクにする、関連データへの導線 */
export function RelatedLink({
  href,
  allowed,
  children,
}: {
  href: string;
  allowed: boolean;
  children: ReactNode;
}) {
  if (!allowed) return children;
  return (
    <Link href={href} className="text-link hover:underline">
      {children}
    </Link>
  );
}

type RelatedCardProps = {
  title: string;
  emptyText: string;
  rows: { id: string; href: string; code: string; name: string; note?: ReactNode }[];
  aside?: ReactNode;
};

/** 関連データの一覧(得意先の製品、材料を使う製品など) */
export function RelatedCard({ title, emptyText, rows, aside }: RelatedCardProps) {
  return (
    <Card>
      <CardHeader className="flex items-center justify-between">
        <CardTitle>{title}</CardTitle>
        {aside}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="divide-y text-[13px] leading-5">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                <Link href={row.href} className="min-w-0 flex-1 truncate text-link hover:underline">
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                </Link>
                {row.note && <span className="shrink-0 text-muted-foreground tabular-nums">{row.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
