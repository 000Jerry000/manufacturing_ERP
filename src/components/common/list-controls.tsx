import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { FilterFields } from "@/components/common/filter-fields";
import { PageSizeSelect } from "@/components/common/page-size-select";
import { SortHead, sortStateOf } from "@/components/common/sort-head";
import type { TableAlign } from "@/components/common/table-layout";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TableCell, TableRow } from "@/components/ui/table";
import { formatCount } from "@/lib/format";
import { type ListState, listHref } from "@/lib/list-href";

type FilterBarProps = {
  pathname: string;
  state: ListState;
  /** 検索しても引き継ぐ項目(並び順・表示件数) */
  keep: string[];
  submitLabel?: string;
  children: ReactNode;
};

/** 一覧や集計の検索条件 */
export function FilterBar({ pathname, state, keep, submitLabel = "検索", children }: FilterBarProps) {
  return (
    <Form
      // 「条件をクリア」などで URL が変わったとき、入力欄を URL の内容に戻す
      key={JSON.stringify(state)}
      action={pathname}
      data-print="hidden"
      className="mb-3 flex flex-wrap items-end gap-x-3 gap-y-2.5 rounded-lg border bg-card px-4 py-3 shadow-panel"
    >
      <FilterFields
        actions={
          <>
            <Button type="submit">
              <Search />
              {submitLabel}
            </Button>
            <Button variant="ghost" asChild>
              <Link href={pathname}>条件をクリア</Link>
            </Button>
          </>
        }
      >
        {children}
      </FilterFields>
      {keep.map((name) => (
        <input key={name} type="hidden" name={name} value={state[name]} />
      ))}
    </Form>
  );
}

export function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    // スマートフォンでは、欄の幅を画面に合わせる
    <div className="flex flex-col gap-1 max-sm:[&>:not(select)]:w-full!">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

type SortableHeadProps = {
  pathname: string;
  state: ListState & { sort: string; dir: string };
  sortKey: string;
  align?: TableAlign;
  children: ReactNode;
};

export function SortableHead({ pathname, state, sortKey, align, children }: SortableHeadProps) {
  return (
    <SortHead sort={sortStateOf(pathname, state, sortKey)} align={align}>
      {children}
    </SortHead>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent @max-[52rem]:block">
      <TableCell colSpan={colSpan} className="@max-[52rem]:block">
        <EmptyState>{children}</EmptyState>
      </TableCell>
    </TableRow>
  );
}

type PaginationProps = {
  pathname: string;
  state: ListState & { page: number; size: number };
  total: number;
};

export function Pagination({ pathname, state, total }: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / state.size));
  const page = Math.min(state.page, lastPage);
  const from = total === 0 ? 0 : (page - 1) * state.size + 1;
  const to = Math.min(page * state.size, total);

  const step = (target: number, label: string, icon: ReactNode, className?: string) =>
    target < 1 || target > lastPage || target === page ? (
      <Button variant="outline" size="icon-sm" disabled aria-label={label} className={className}>
        {icon}
      </Button>
    ) : (
      <Button variant="outline" size="icon-sm" asChild className={className}>
        <Link href={listHref(pathname, state, { page: target })} aria-label={label}>
          {icon}
        </Link>
      </Button>
    );

  return (
    <nav
      aria-label="ページ送り"
      data-print="hidden"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-surface px-4 py-2 text-xs text-muted-foreground tabular-nums"
    >
      <span>
        全 {formatCount(total)} 件中 {formatCount(from)}〜{formatCount(to)} 件を表示
      </span>
      <span className="flex items-center gap-4">
        <PageSizeSelect pathname={pathname} state={state} />
        <span className="flex items-center gap-1">
          {step(1, "最初のページ", <ChevronsLeft />, "max-sm:hidden")}
          {step(page - 1, "前のページ", <ChevronLeft />)}
          <span className="px-2">
            {page} / {lastPage} ページ
          </span>
          {step(page + 1, "次のページ", <ChevronRight />)}
          {step(lastPage, "最後のページ", <ChevronsRight />, "max-sm:hidden")}
        </span>
      </span>
    </nav>
  );
}
