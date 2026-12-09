import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { ALIGN_CLASS, PINNED, STACKED, type TableAlign, truncatedTitle } from "@/components/common/table-layout";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type TableColumn<Row> = {
  label: string;
  value: (row: Row) => ReactNode;
  /** 指定すると、見出しから並べ替えられる(一覧画面だけで使う) */
  sortKey?: string;
  /** 金額や数量は右にそろえる */
  align?: TableAlign;
  className?: string;
};

/** 権限によって列を出し分けられるよう、false の列は無視する */
export type TableColumns<Row> = readonly (TableColumn<Row> | false | null | undefined)[];

/** 表の下に置く合計。金額は最後の列の下にそろえる */
export type TableTotal = { label: string; value: string; isStrong?: boolean };

type DataTableProps<Row> = {
  columns: TableColumns<Row>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  empty: string;
  /** 見出しと金額だけの合計 */
  totals?: readonly TableTotal[] | false;
  /** 列ごとの合計。列数に合わせた TableCell を渡す */
  footer?: ReactNode;
  rowClassName?: (row: Row) => string | undefined;
};

/** 詳細画面や集計の表。検索・並べ替え・選択のある一覧には DataList を使う */
export function DataTable<Row>({ columns, rows, rowKey, empty, totals, footer, rowClassName }: DataTableProps<Row>) {
  const visible = columns.filter((column) => !!column);
  if (rows.length === 0) return <EmptyState className="border-t">{empty}</EmptyState>;
  // 行の番号は、その行が何かを表さないため、次の列を見出しにする
  const nameIndex = visible[0]?.align === "index" ? 1 : 0;
  // 列ごとの合計は列の位置で意味が決まるため、その表はカードにせず、横に動かして見る
  const stacked = (name: keyof typeof STACKED) => (footer ? undefined : STACKED[name]);
  return (
    <Table role="table" className={stacked("table")}>
      <TableHeader role="rowgroup" className={stacked("header")}>
        <TableRow role="row">
          {visible.map((column, index) => (
            <TableHead
              key={column.label}
              role="columnheader"
              className={cn(column.align && ALIGN_CLASS[column.align], index === nameIndex && PINNED.cell)}
            >
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup" className={stacked("body")}>
        {rows.map((row) => (
          <TableRow key={rowKey(row)} role="row" className={cn(stacked("row"), rowClassName?.(row))}>
            {visible.map((column, index) => {
              const value = column.value(row);
              return (
                <TableCell
                  key={column.label}
                  role="cell"
                  data-label={column.label}
                  title={truncatedTitle(value, column.className)}
                  className={cn(
                    column.align && ALIGN_CLASS[column.align],
                    column.className,
                    stacked("cell"),
                    index === nameIndex && [PINNED.cell, !footer && PINNED.stacked, stacked("firstCell")],
                    index < nameIndex && !footer && "max-sm:hidden",
                  )}
                >
                  {value}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
      {footer && <TableFooter>{footer}</TableFooter>}
      {totals && (
        <TableFooter role="rowgroup" className={STACKED.body}>
          {totals.map(({ label, value, isStrong }) => (
            <TableRow
              key={label}
              role="row"
              className="max-sm:flex max-sm:justify-between max-sm:gap-4 max-sm:px-4 max-sm:py-2"
            >
              <TableCell
                role="cell"
                colSpan={visible.length - 1}
                className="text-right font-normal text-muted-foreground max-sm:p-0! max-sm:text-left"
              >
                {label}
              </TableCell>
              <TableCell
                role="cell"
                className={cn("text-right tabular-nums max-sm:p-0!", isStrong ? "font-bold" : "font-normal")}
              >
                {value}
              </TableCell>
            </TableRow>
          ))}
        </TableFooter>
      )}
    </Table>
  );
}

type TableCardProps<Row> = DataTableProps<Row> & { title: string; aside?: ReactNode; className?: string };

/** 詳細画面で使う、見出し付きの表 */
export function TableCard<Row>({ title, aside, className, ...table }: TableCardProps<Row>) {
  return (
    <Card className={cn("gap-0 overflow-hidden py-0", className)}>
      <CardHeader className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1.5">
        <CardTitle>{title}</CardTitle>
        {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
      </CardHeader>
      <DataTable {...table} />
    </Card>
  );
}
