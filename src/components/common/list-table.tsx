"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { BulkActionButton, type BulkActionItem } from "@/components/common/bulk-action-button";
import { ExportButtons } from "@/components/common/export-buttons";
import { SortHead, type SortState } from "@/components/common/sort-head";
import { ALIGN_CLASS, PINNED, STACKED, type TableAlign, truncatedTitle } from "@/components/common/table-layout";
import { rememberDisplay } from "@/components/shell/navigation-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ListHead = { label: string; align?: TableAlign; className?: string; sort?: SortState };
export type ListRow = { key: string; name: string; cells: ReactNode[]; className?: string };

/** 選択の列(幅 2.5rem)の右に固定する */
const PINNED_BESIDE_CHECKBOX = cn(PINNED.cell, "left-10");

type ListTableProps = {
  /** 検索条件やページが変わったことを見分ける文字列。変わると選択を解除する */
  scope: string;
  total: number;
  /** 検索条件に一致するすべての行の合計など */
  summary?: ReactNode;
  heads: ListHead[];
  rows: ListRow[];
  empty: ReactNode;
  /** 表示する列を覚える Cookie */
  columnCookie: { name: string; path: string };
  defaultHidden: string[];
  exportPath: string;
  exportParams: Record<string, string | number>;
  bulkActions: BulkActionItem[];
};

/** 一覧の表。並べ替え、行の選択、まとめての処理、表示する列の切り替えを行う */
export function ListTable(props: ListTableProps) {
  const { scope, total, summary, heads, rows, columnCookie, bulkActions } = props;
  const [hidden, setHidden] = useState<readonly string[]>(props.defaultHidden);
  const [selection, setSelection] = useState<{ scope: string; keys: readonly string[] }>({ scope, keys: [] });

  const selectedKeys = new Set(selection.scope === scope ? selection.keys : []);
  const selected = rows.filter((row) => selectedKeys.has(row.key)).map((row) => row.key);
  const select = (keys: readonly string[]) => setSelection({ scope, keys });
  const isSelecting = selected.length > 0;

  const changeHidden = (next: readonly string[]) => {
    setHidden(next);
    rememberDisplay(columnCookie.name, next.join(","), columnCookie.path);
  };
  // 最初の列は、行を見分けて詳細を開くために必ず表示する
  const columns = heads
    .map((head, index) => ({ ...head, index }))
    .filter(({ label, index }) => index === 0 || !hidden.includes(label));
  const sortable = heads.filter((head) => head.sort);

  const allState = isSelecting ? (selected.length === rows.length ? true : "indeterminate") : false;
  const selectAll = (
    <Checkbox
      checked={allState}
      aria-label="このページの行をすべて選択"
      onCheckedChange={(checked) => select(checked === true ? rows.map((row) => row.key) : [])}
    />
  );

  return (
    <>
      <div
        data-print="hidden"
        className={cn(
          "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-1.5 text-[13px]",
          isSelecting && "sticky top-14 z-10 bg-accent",
        )}
      >
        {isSelecting ? (
          <>
            <span className="inline-flex items-center gap-2 font-bold sm:hidden">{selectAll}</span>
            <span role="status" className="font-bold text-accent-foreground">
              {selected.length}件を選択中
            </span>
            {bulkActions.map((item) => (
              <BulkActionButton key={item.label} item={item} selected={selected} onDone={select} />
            ))}
            <ExportButtons
              size="sm"
              label="選択した行"
              path={props.exportPath}
              params={{ ...props.exportParams, ids: selected.join(",") }}
            />
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => select([])}>
              <X />
              選択を解除
            </Button>
          </>
        ) : (
          <>
            {rows.length > 0 && <span className="inline-flex sm:hidden">{selectAll}</span>}
            <span className="tabular-nums">
              全 <strong>{formatCount(total)}</strong> 件
            </span>
            {summary}
            <span className="ml-auto flex items-center gap-1">
              {sortable.length > 0 && <SortMenu heads={sortable} />}
              <ColumnMenu heads={heads} hidden={hidden} onChange={changeHidden} />
            </span>
          </>
        )}
      </div>

      {rows.length === 0 ? (
        props.empty
      ) : (
        <Table
          role="table"
          containerClassName="group-data-fits/table:overflow-x-visible"
          className={STACKED.table}
        >
          <TableHeader
            role="rowgroup"
            // 横に収まる表は、下へ動かしても見出しが見えるようにする
            className={cn(
              "max-sm:hidden",
              !isSelecting &&
                "group-data-fits/table:sticky group-data-fits/table:top-14 group-data-fits/table:z-10 group-data-fits/table:shadow-[0_1px_0_var(--border)]",
            )}
          >
            <TableRow role="row">
              <TableHead role="columnheader" data-print="hidden" className="sticky left-0 z-[1] w-10 min-w-10 bg-inherit pr-0">
                {selectAll}
              </TableHead>
              {columns.map((head) => {
                const pinned = head.index === 0 ? PINNED_BESIDE_CHECKBOX : undefined;
                return head.sort ? (
                  <SortHead key={head.label} sort={head.sort} align={head.align} className={pinned}>
                    {head.label}
                  </SortHead>
                ) : (
                  <TableHead
                    key={head.label}
                    role="columnheader"
                    className={cn(head.align && ALIGN_CLASS[head.align], pinned)}
                  >
                    {head.label}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup" className={STACKED.body}>
            {rows.map((row) => {
              const isSelected = selectedKeys.has(row.key);
              return (
                <TableRow
                  key={row.key}
                  role="row"
                  data-state={isSelected ? "selected" : undefined}
                  className={cn(STACKED.row, "max-sm:relative max-sm:pr-12", row.className)}
                >
                  <TableCell
                    role="cell"
                    data-print="hidden"
                    className="sticky left-0 z-[1] w-10 min-w-10 bg-inherit pr-0 max-sm:absolute max-sm:top-3.5 max-sm:right-4 max-sm:left-auto max-sm:w-auto max-sm:min-w-0 max-sm:p-0!"
                  >
                    <Checkbox
                      checked={isSelected}
                      aria-label={`${row.name}を選択`}
                      onCheckedChange={(checked) =>
                        select(checked === true ? [...selected, row.key] : selected.filter((key) => key !== row.key))
                      }
                    />
                  </TableCell>
                  {columns.map((head) => {
                    const cell = row.cells[head.index];
                    return (
                      <TableCell
                        key={head.label}
                        role="cell"
                        data-label={head.label}
                        title={truncatedTitle(cell, head.className)}
                        className={cn(
                          head.align && ALIGN_CLASS[head.align],
                          head.className,
                          STACKED.cell,
                          head.index === 0 && [PINNED_BESIDE_CHECKBOX, PINNED.stacked, STACKED.firstCell],
                        )}
                      >
                        {cell}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </>
  );
}

type ColumnMenuProps = { heads: ListHead[]; hidden: readonly string[]; onChange: (hidden: readonly string[]) => void };

function ColumnMenu({ heads, hidden, onChange }: ColumnMenuProps) {
  const choices = heads.slice(1);
  const shown = choices.filter((head) => !hidden.includes(head.label));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <Columns3 />
          表示する列
          {shown.length < choices.length && `(${shown.length + 1}/${heads.length})`}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>表示する列</DropdownMenuLabel>
        {choices.map(({ label }) => (
          <DropdownMenuCheckboxItem
            key={label}
            checked={!hidden.includes(label)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onChange(checked ? hidden.filter((name) => name !== label) : [...hidden, label])
            }
          >
            {label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={shown.length === choices.length} onSelect={() => onChange([])}>
          すべての列を表示
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 見出しのないスマートフォンの表示で使う、並べ替えのメニュー */
function SortMenu({ heads }: { heads: ListHead[] }) {
  const current = heads.find((head) => head.sort?.direction);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground sm:hidden">
          <ArrowUpDown />
          {current?.label ?? "並べ替え"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>並べ替え</DropdownMenuLabel>
        {heads.map(({ label, sort }) => (
          <DropdownMenuItem key={label} asChild>
            <Link href={sort!.href}>
              {label}
              {sort!.direction === "asc" && <ArrowUp className="ml-auto" aria-label="昇順" />}
              {sort!.direction === "desc" && <ArrowDown className="ml-auto" aria-label="降順" />}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
