"use client";

import { ArrowDownWideNarrow } from "lucide-react";
import { type Control, type FieldPath, type FieldValues } from "react-hook-form";
import { CellInput } from "@/components/common/cell-input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { OpenInvoice } from "@/features/payments/queries";
import { distribute, enteredYen } from "@/features/payments/schema";
import { formatYen } from "@/lib/format";
import { type Decimal, sum } from "@/lib/money";
import { cn } from "@/lib/utils";

type AllocationTableProps<T extends FieldValues, C, O> = {
  /** allocations.N.amount を持つフォーム */
  control: Control<T, C, O>;
  invoices: OpenInvoice[];
  values: { amount: string }[];
  /** 請求に割り当てられる金額 */
  available: Decimal;
  error?: string;
  onDistribute: (amounts: string[]) => void;
};

/** 入金を、どの請求にいくら充てるかを入力する表 */
export function AllocationTable<T extends FieldValues, C, O>(props: AllocationTableProps<T, C, O>) {
  const { invoices, available } = props;
  const rest = available.sub(sum(props.values.map((row) => enteredYen(row.amount))));
  return (
    <section className="border-b">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6 pb-3">
        <div>
          <h2 className="font-bold">請求への消込</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            充てる請求が決まらない分は、未消込のまま残して、あとから消し込めます。
          </p>
        </div>
        {invoices.length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={available.isZero()}
            onClick={() => props.onDistribute(distribute(available, invoices.map((row) => row.outstanding)))}
          >
            <ArrowDownWideNarrow />
            期限の早い請求から充てる
          </Button>
        )}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>請求番号</TableHead>
            <TableHead>締日</TableHead>
            <TableHead>支払期限</TableHead>
            <TableHead className="text-right">請求額(税込)</TableHead>
            <TableHead className="text-right">未入金</TableHead>
            <TableHead className="w-44 min-w-40">消込額(円)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="h-16 text-center text-muted-foreground">
                入金が残っている請求はありません。
              </TableCell>
            </TableRow>
          )}
          {invoices.map((invoice, index) => (
            <TableRow key={invoice.id} className="hover:bg-transparent">
              <TableCell className="pt-3.5 align-top">{invoice.number}</TableCell>
              <TableCell className="pt-3.5 align-top">{invoice.closingDate}</TableCell>
              <TableCell className="pt-3.5 align-top">{invoice.dueDate}</TableCell>
              <TableCell className="pt-3.5 text-right align-top tabular-nums">{formatYen(invoice.totalAmount)}</TableCell>
              <TableCell className="pt-3.5 text-right align-top tabular-nums">{formatYen(invoice.outstanding)}</TableCell>
              <TableCell className="align-top">
                <CellInput
                  control={props.control}
                  name={`allocations.${index}.amount` as FieldPath<T>}
                  label={`${invoice.number}の消込額`}
                  numeric
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t px-6 py-3 text-right text-sm text-muted-foreground">
        未消込で残る金額{" "}
        <strong className={cn("text-base tabular-nums", rest.isNegative() ? "text-destructive" : "text-foreground")}>
          {formatYen(rest)}
        </strong>
        {props.error && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {props.error}
          </p>
        )}
      </div>
    </section>
  );
}
