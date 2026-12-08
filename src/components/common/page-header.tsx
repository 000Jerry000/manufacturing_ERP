import type { ReactNode } from "react";
import { Breadcrumbs, type Trail } from "@/components/common/breadcrumbs";

type PageHeaderProps = {
  title: string;
  /** パンくずリストに示す名前。省略すると title と同じ */
  crumb?: string;
  description?: ReactNode;
  /** 見出しの横に置く状態表示 */
  badge?: ReactNode;
  /** 業務のグループと現在の画面の間にある階層(一覧や、元の伝票) */
  trail?: Trail;
  actions?: ReactNode;
};

/** 画面の見出し。本文と区別するため、横幅いっぱいの白い帯にする。すぐ下に SubNav を置くと、帯の中のタブになる */
export function PageHeader({ title, crumb = title, description, badge, trail = [], actions }: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      className="-mx-(--gutter) mb-4 border-b bg-card px-(--gutter) pt-3 pb-3.5 has-[+[data-slot=sub-nav]]:mb-0 has-[+[data-slot=sub-nav]]:border-b-0 has-[+[data-slot=sub-nav]]:pb-2"
    >
      <Breadcrumbs trail={trail} title={crumb} />
      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl leading-7 font-bold">{title}</h1>
            {badge}
          </div>
          {description && <p className="text-[13px] leading-5 text-muted-foreground">{description}</p>}
        </div>
        {actions && (
          <div data-print="hidden" className="flex flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
