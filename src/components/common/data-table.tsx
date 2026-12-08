import type { ReactNode } from "react";
import { EmptyRow, SortableHead } from "@/components/common/list-controls";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type TableColumn<Row> = {
  label: string;
  value: (row: Row) => ReactNode;
  /** 指定すると、見出しから並べ替えられる(一覧画面だけで使う) */
  sortKey?: string;
  /** 金額や数量は右にそろえる */
  align?: "right" | "center";
  className?: string;
};

/** 権限によって列を出し分けられるよう、false の列は無視する */
export type TableColumns<Row> = readonly (TableColumn<Row> | false | null | undefined)[];

type DataTableProps<Row> = {
  columns: TableColumns<Row>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  empty: string;
  /** 合計行。列数に合わせた TableCell を渡す */
  footer?: ReactNode;
  sorting?: { path: string; state: Record<string, string | number> & { sort: string; dir: string } };
  rowClassName?: (row: Row) => string | undefined;
};

const alignClass = { right: "text-right tabular-nums", center: "text-center" } as const;

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  empty,
  footer,
  sorting,
  rowClassName,
}: DataTableProps<Row>) {
  const visible = columns.filter((column) => !!column);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {visible.map((column) =>
            sorting && column.sortKey ? (
              <SortableHead
                key={column.label}
                pathname={sorting.path}
                state={sorting.state}
                sortKey={column.sortKey}
                align={column.align}
              >
                {column.label}
              </SortableHead>
            ) : (
              <TableHead key={column.label} className={column.align && alignClass[column.align]}>
                {column.label}
              </TableHead>
            ),
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 && <EmptyRow colSpan={visible.length}>{empty}</EmptyRow>}
        {rows.map((row) => (
          <TableRow key={rowKey(row)} className={rowClassName?.(row)}>
            {visible.map((column) => (
              <TableCell
                key={column.label}
                className={cn(column.align && alignClass[column.align], column.className)}
              >
                {column.value(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
      {footer && rows.length > 0 && <TableFooter>{footer}</TableFooter>}
    </Table>
  );
}

type TableCardProps<Row> = DataTableProps<Row> & { title: string; aside?: ReactNode; className?: string };

/** 詳細画面で使う、見出し付きの表 */
export function TableCard<Row>({ title, aside, className, ...table }: TableCardProps<Row>) {
  return (
    <Card className={cn("gap-0 overflow-hidden py-0", className)}>
      <CardHeader className="flex items-center justify-between py-3">
        <CardTitle>{title}</CardTitle>
        {aside && <div className="flex items-center gap-2">{aside}</div>}
      </CardHeader>
      <DataTable {...table} />
    </Card>
  );
}
