import type { ComponentProps, ReactNode } from "react";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * 入力欄を並べた表。枠の幅が足りないとき(タブレットやスマートフォン)は、横に動かさずに入力できるように、
 * 1 行を項目名の付いた入力欄のまとまりにする。見出しには通常の TableHead を使い、FormCell に同じ項目名を渡す。
 */
export function FormTable({ className, ...props }: ComponentProps<typeof Table>) {
  return (
    <div className="@container">
      <Table role="table" className={cn("@max-[52rem]:block", className)} {...props} />
    </div>
  );
}

/** 見出しの行。TableHead を並べる。幅が足りないときは、すべてを選ぶ欄だけを残す */
export function FormHead({ children }: { children: ReactNode }) {
  return (
    <TableHeader
      role="rowgroup"
      className="@max-[52rem]:block @max-[52rem]:not-has-[[role=checkbox]]:hidden @max-[52rem]:[&_th]:hidden @max-[52rem]:[&_th:has([role=checkbox])]:flex @max-[52rem]:[&_th:has([role=checkbox])]:w-auto @max-[52rem]:[&_th:has([role=checkbox])]:items-center @max-[52rem]:[&_th:has([role=checkbox])]:gap-2 @max-[52rem]:[&_th:has([role=checkbox])]:px-4 @max-[52rem]:[&_th:has([role=checkbox])]:after:content-['すべて選択']"
    >
      <TableRow role="row" className="@max-[52rem]:block">
        {children}
      </TableRow>
    </TableHeader>
  );
}

export function FormBody(props: ComponentProps<typeof TableBody>) {
  return <TableBody role="rowgroup" className="@max-[52rem]:block" {...props} />;
}

export function FormRow({ className, ...props }: ComponentProps<typeof TableRow>) {
  return (
    <TableRow
      role="row"
      className={cn(
        "hover:bg-transparent @max-[52rem]:relative @max-[52rem]:grid @max-[52rem]:grid-cols-4 @max-[52rem]:gap-x-4 @max-[52rem]:gap-y-2.5 @max-[52rem]:px-4 @max-[52rem]:py-3 @max-[36rem]:grid-cols-2",
        className,
      )}
      {...props}
    />
  );
}

const SPANS = {
  /** 品名など、行の見出しになる列 */
  main: "@max-[52rem]:-order-1 @max-[52rem]:col-span-full @max-[52rem]:pr-8! @max-[52rem]:font-medium @max-[52rem]:before:hidden",
  /** 選択欄や行の削除など、行の見出しの右に置くもの */
  corner: "@max-[52rem]:absolute @max-[52rem]:top-2.5 @max-[52rem]:right-4 @max-[52rem]:w-auto! @max-[52rem]:before:hidden",
  /** 長い文字を入力する列 */
  wide: "@max-[52rem]:col-span-2",
  normal: "",
} as const;

type FormCellProps = ComponentProps<typeof TableCell> & {
  /** 見出しと同じ項目名 */
  label?: string;
  span?: keyof typeof SPANS;
};

export function FormCell({ label, span = "normal", className, ...props }: FormCellProps) {
  return (
    <TableCell
      role="cell"
      data-label={label}
      className={cn(
        "align-top @max-[52rem]:min-w-0 @max-[52rem]:p-0! @max-[52rem]:text-left @max-[52rem]:whitespace-normal @max-[52rem]:before:mb-0.5 @max-[52rem]:before:block @max-[52rem]:before:text-[11px] @max-[52rem]:before:leading-4 @max-[52rem]:before:font-normal @max-[52rem]:before:text-muted-foreground @max-[52rem]:before:content-[attr(data-label)]",
        SPANS[span],
        className,
      )}
      {...props}
    />
  );
}
