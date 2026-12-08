"use client";

import { FileCheck, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { toast } from "sonner";
import { FormField, fieldAria } from "@/components/common/form-field";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { EmptyRow } from "@/components/common/list-controls";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TableCell, TableFooter, TableHead, TableRow } from "@/components/ui/table";
import { createInvoicesAction } from "@/features/invoices/actions";
import { formatYen } from "@/lib/format";
import { sum } from "@/lib/money";
import { useSend } from "@/lib/use-send";

export type ClosingRow = {
  customerId: string;
  code: string;
  name: string;
  closingDate: string;
  dueDate: string;
  saleCount: number;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  isNegative: boolean;
  /** 対象の売上の一覧。参照する権限がなければ null */
  salesHref: string | null;
};

const slashed = (isoDate: string) => isoDate.replaceAll("-", "/");

/** 締日が来た得意先を選び、請求をまとめて作る */
export function ClosingForm({ rows, canCreate, today }: { rows: ClosingRow[]; canCreate: boolean; today: string }) {
  const router = useRouter();
  const send = useSend();
  const [isPending, startTransition] = useTransition();
  const billable = rows.filter((row) => !row.isNegative);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [issueDate, setIssueDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const targets = billable.filter((row) => !excluded.has(row.customerId));

  const toggle = (customerId: string) => {
    const next = new Set(excluded);
    if (!next.delete(customerId)) next.add(customerId);
    setExcluded(next);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await send(createInvoicesAction, {
        issueDate,
        notes,
        targets: targets.map(({ customerId, closingDate }) => ({ customerId, closingDate })),
      });
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
        return;
      }
      toast.success(`請求を${result.data.length}件作成しました`);
      router.push(result.data.length === 1 ? `/invoices/${result.data[0]!.id}` : "/invoices");
    });
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card className="gap-0 overflow-hidden rounded-t-none py-0">
        <CardHeader className="py-3">
          <CardTitle>請求する得意先({rows.length}件)</CardTitle>
        </CardHeader>
        <FormTable>
          <FormHead>
            {canCreate && (
              <TableHead className="w-10 min-w-10">
                <Checkbox
                  aria-label="すべての得意先を選択"
                  checked={targets.length > 0 && targets.length === billable.length}
                  disabled={billable.length === 0}
                  onCheckedChange={(checked) =>
                    setExcluded(new Set(checked === true ? [] : billable.map((row) => row.customerId)))
                  }
                />
              </TableHead>
            )}
            <TableHead>得意先</TableHead>
            <TableHead>締日</TableHead>
            <TableHead>支払期限</TableHead>
            <TableHead className="text-right">売上の件数</TableHead>
            <TableHead className="text-right">小計(税抜)</TableHead>
            <TableHead className="text-right">消費税</TableHead>
            <TableHead className="text-right">請求額(税込)</TableHead>
          </FormHead>
          <FormBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={8}>締日が来ていて、まだ請求していない売上はありません。</EmptyRow>
            )}
            {rows.map((row) => (
              <FormRow key={row.customerId}>
                {canCreate && (
                  <FormCell span="corner">
                    <Checkbox
                      aria-label={`${row.name}を選択`}
                      checked={!row.isNegative && !excluded.has(row.customerId)}
                      disabled={row.isNegative}
                      onCheckedChange={() => toggle(row.customerId)}
                    />
                  </FormCell>
                )}
                <FormCell span="main">
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                  {row.isNegative && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      返品や値引が売上を上回るため、次の締日に繰り越します
                    </span>
                  )}
                </FormCell>
                <FormCell label="締日">{slashed(row.closingDate)}</FormCell>
                <FormCell label="支払期限">{slashed(row.dueDate)}</FormCell>
                <FormCell label="売上の件数" className="text-right tabular-nums">
                  {row.salesHref ? (
                    <Link href={row.salesHref} className="text-link hover:underline">
                      {row.saleCount}件
                    </Link>
                  ) : (
                    `${row.saleCount}件`
                  )}
                </FormCell>
                <FormCell label="小計(税抜)" className="text-right tabular-nums">{formatYen(row.subtotal)}</FormCell>
                <FormCell label="消費税" className="text-right tabular-nums">{formatYen(row.taxAmount)}</FormCell>
                <FormCell label="請求額(税込)" className="text-right font-bold tabular-nums">
                  {formatYen(row.totalAmount)}
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
          {canCreate && targets.length > 0 && (
            <TableFooter className="@max-[52rem]:block">
              <TableRow className="hover:bg-transparent @max-[52rem]:flex @max-[52rem]:justify-between @max-[52rem]:px-1">
                <TableCell colSpan={7} className="text-right font-normal text-muted-foreground">
                  選択した{targets.length}件の合計
                </TableCell>
                <TableCell className="text-right font-bold tabular-nums">
                  {formatYen(sum(targets.map((row) => row.totalAmount)))}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </FormTable>
        {canCreate && billable.length > 0 && (
          <div className="flex flex-wrap items-start gap-4 border-t p-4">
            <FormField id="issueDate" label="請求日" required error={errors.issueDate}>
              <Input
                {...fieldAria("issueDate", errors.issueDate)}
                type="date"
                className="w-40"
                value={issueDate}
                onChange={(event) => setIssueDate(event.target.value)}
              />
            </FormField>
            <FormField
              id="notes"
              label="備考"
              hint="選択したすべての請求書に印刷されます"
              error={errors.notes}
              className="min-w-60 flex-1"
            >
              <Input
                {...fieldAria("notes", errors.notes, "hint")}
                maxLength={500}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </FormField>
            <Button type="submit" disabled={isPending || targets.length === 0} className="sm:mt-6">
              {isPending ? <Loader2 className="animate-spin" /> : <FileCheck />}
              選択した{targets.length}件の請求を作成
            </Button>
          </div>
        )}
      </Card>
    </form>
  );
}
