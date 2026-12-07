import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatCount } from "@/lib/format";

/** 一覧画面の検索条件・並び順・ページは、すべて URL パラメーターで持つ */
type ListState = Record<string, string | number>;

export function listHref(pathname: string, state: ListState, changes: ListState = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...state, ...changes })) {
    if (value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${pathname}?${text}` : pathname;
}

type FilterBarProps = {
  pathname: string;
  state: ListState;
  /** 検索しても引き継ぐ項目(並び順・表示件数) */
  keep: string[];
  submitLabel?: string;
  children: ReactNode;
};

export function FilterBar({ pathname, state, keep, submitLabel = "検索", children }: FilterBarProps) {
  return (
    <Form
      // 「条件をクリア」などで URL が変わったとき、入力欄を URL の内容に戻す
      key={JSON.stringify(state)}
      action={pathname}
      className="flex flex-wrap items-end gap-3 rounded-t-lg border border-b-0 bg-card p-4"
    >
      {children}
      {keep.map((name) => (
        <input key={name} type="hidden" name={name} value={state[name]} />
      ))}
      <div className="flex gap-2">
        <Button type="submit">
          <Search />
          {submitLabel}
        </Button>
        <Button variant="ghost" asChild>
          <Link href={pathname}>条件をクリア</Link>
        </Button>
      </div>
    </Form>
  );
}

export function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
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
  align?: "right" | "center";
  children: ReactNode;
};

export function SortableHead({ pathname, state, sortKey, align, children }: SortableHeadProps) {
  const active = state.sort === sortKey;
  const nextDirection = active && state.dir === "asc" ? "desc" : "asc";
  const Icon = !active ? ChevronsUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      aria-sort={!active ? "none" : state.dir === "asc" ? "ascending" : "descending"}
      className={align === "right" ? "text-right" : align === "center" ? "text-center" : undefined}
    >
      <Link
        href={listHref(pathname, state, { sort: sortKey, dir: nextDirection, page: 1 })}
        className="inline-flex items-center gap-1 hover:text-primary"
      >
        {children}
        <Icon className={active ? "size-3.5" : "size-3.5 opacity-40"} aria-hidden="true" />
      </Link>
    </TableHead>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="py-12 text-center whitespace-normal text-muted-foreground">
        {children}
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

  const step = (target: number, label: string, icon: ReactNode) =>
    target < 1 || target > lastPage ? (
      <Button variant="outline" size="icon-sm" disabled aria-label={label}>
        {icon}
      </Button>
    ) : (
      <Button variant="outline" size="icon-sm" asChild>
        <Link href={listHref(pathname, state, { page: target })} aria-label={label}>
          {icon}
        </Link>
      </Button>
    );

  return (
    <nav
      aria-label="ページ送り"
      className="flex items-center justify-between gap-4 border-t px-4 py-2.5 text-xs text-muted-foreground tabular-nums"
    >
      <span>
        全 {formatCount(total)} 件中 {formatCount(from)}〜{formatCount(to)} 件を表示
      </span>
      <span className="flex items-center gap-2">
        {step(page - 1, "前のページ", <ChevronLeft />)}
        <span>
          {page} / {lastPage} ページ
        </span>
        {step(page + 1, "次のページ", <ChevronRight />)}
      </span>
    </nav>
  );
}
