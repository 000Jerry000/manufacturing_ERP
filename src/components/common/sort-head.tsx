import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ALIGN_CLASS, type TableAlign } from "@/components/common/table-layout";
import { TableHead } from "@/components/ui/table";
import { type ListState, listHref } from "@/lib/list-href";
import { cn } from "@/lib/utils";

export type SortState = { href: string; direction: "asc" | "desc" | null };

export function sortStateOf(pathname: string, state: ListState & { sort: string; dir: string }, sortKey: string): SortState {
  const isActive = state.sort === sortKey;
  return {
    href: listHref(pathname, state, { sort: sortKey, dir: isActive && state.dir === "asc" ? "desc" : "asc", page: 1 }),
    direction: !isActive ? null : state.dir === "asc" ? "asc" : "desc",
  };
}

type SortHeadProps = { sort: SortState; align?: TableAlign; className?: string; children: ReactNode };

/** 並べ替えられる見出し。押すたびに昇順と降順を切り替える */
export function SortHead({ sort, align, className, children }: SortHeadProps) {
  const Icon = sort.direction === "asc" ? ArrowUp : sort.direction === "desc" ? ArrowDown : ChevronsUpDown;
  return (
    <TableHead
      role="columnheader"
      aria-sort={sort.direction === "asc" ? "ascending" : sort.direction === "desc" ? "descending" : "none"}
      className={cn(align && ALIGN_CLASS[align], className)}
    >
      <Link
        href={sort.href}
        className={cn("inline-flex items-center gap-1 hover:text-link", sort.direction && "text-link")}
      >
        {children}
        <Icon className={sort.direction ? "size-3.5" : "size-3.5 opacity-45"} aria-hidden="true" />
      </Link>
    </TableHead>
  );
}
