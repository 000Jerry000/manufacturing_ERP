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
import { TableHead } from "@/components/ui/table";
import { createIndividualInvoiceAction } from "@/features/invoices/actions";
import type { TaxRounding } from "@/generated/prisma/enums";
import { formatYen } from "@/lib/format";
import { summarizeTax } from "@/lib/money";
import { nextClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { useSend } from "@/lib/use-send";

type IndividualFormProps = {
  today: string;
  customer: {
    id: string;
    name: string;
    paymentTerms: string;
    closingDay: number;
    paymentMonthOffset: number;
    paymentDay: number;
    taxRounding: TaxRounding;
  };
  sales: {
    id: string;
    /** 売上を参照する権限がなければ null */
    href: string | null;
    number: string;
    type: string;
    salesDate: string;
    orderNumber: string;
    shipmentNumber: string;
    name: string;
    amount: string;
    lines: { amount: string; taxRate: number }[];
  }[];
  initialSaleIds: string[];
};

/** 売上を選び、1 つの請求を作る */
export function IndividualForm({ today, customer, sales, initialSaleIds }: IndividualFormProps) {
  const router = useRouter();
  const send = useSend();
  const [isPending, startTransition] = useTransition();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(initialSaleIds));
  // 締めた場合と同じ支払条件を、初期値にする
  const dueDateFor = (issueDate: string) =>
    issueDate && paymentDueDate(nextClosingDate(issueDate, customer.closingDay), customer);
  const [values, setValues] = useState({ issueDate: today, dueDate: dueDateFor(today), notes: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const targets = sales.filter((sale) => selected.has(sale.id));
  const tax = summarizeTax(
    targets.flatMap((sale) => sale.lines),
    customer.taxRounding,
  );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await send(createIndividualInvoiceAction, {
        ...values,
        customerId: customer.id,
        saleIds: targets.map((sale) => sale.id),
      });
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
        return;
      }
      toast.success(`請求を作成しました(${result.data.number})`);
      router.push(`/invoices/${result.data.id}`);
    });
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <CardTitle>{customer.name}</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">{customer.paymentTerms}</p>
          </div>
          <Link href="/invoices/individual" className="text-sm text-link hover:underline">
            得意先を選び直す
          </Link>
        </CardHeader>
        <FormTable>
          <FormHead>
            <TableHead className="w-10 min-w-10">
              <Checkbox
                aria-label="すべての売上を選択"
                checked={sales.length > 0 && targets.length === sales.length}
                disabled={sales.length === 0}
                onCheckedChange={(checked) =>
                  setSelected(new Set(checked === true ? sales.map((sale) => sale.id) : []))
                }
              />
            </TableHead>
            <TableHead>計上日</TableHead>
            <TableHead>売上番号</TableHead>
            <TableHead>種類</TableHead>
            <TableHead>受注番号</TableHead>
            <TableHead>出荷番号</TableHead>
            <TableHead>品名</TableHead>
            <TableHead className="text-right">金額(税抜)</TableHead>
          </FormHead>
          <FormBody>
            {sales.length === 0 && (
              <EmptyRow colSpan={8}>この得意先には、請求していない売上がありません。</EmptyRow>
            )}
            {sales.map((sale) => (
              <FormRow key={sale.id}>
                <FormCell span="corner">
                  <Checkbox
                    aria-label={`${sale.number}を選択`}
                    checked={selected.has(sale.id)}
                    onCheckedChange={() => toggle(sale.id)}
                  />
                </FormCell>
                <FormCell span="main">{sale.salesDate}</FormCell>
                <FormCell label="売上番号">
                  {sale.href ? (
                    <Link href={sale.href} className="text-link hover:underline">
                      {sale.number}
                    </Link>
                  ) : (
                    sale.number
                  )}
                </FormCell>
                <FormCell label="種類">{sale.type}</FormCell>
                <FormCell label="受注番号">{sale.orderNumber}</FormCell>
                <FormCell label="出荷番号">{sale.shipmentNumber}</FormCell>
                <FormCell label="品名">{sale.name}</FormCell>
                <FormCell label="金額(税抜)" className="text-right tabular-nums">{formatYen(sale.amount)}</FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
        {sales.length > 0 && (
          <div className="flex flex-col gap-6 border-t p-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
              <FormField id="issueDate" label="請求日" required error={errors.issueDate}>
                <Input
                  {...fieldAria("issueDate", errors.issueDate)}
                  type="date"
                  className="w-40"
                  max={today}
                  value={values.issueDate}
                  onChange={({ target }) =>
                    setValues({ ...values, issueDate: target.value, dueDate: dueDateFor(target.value) })
                  }
                />
              </FormField>
              <FormField
                id="dueDate"
                label="支払期限"
                required
                hint="初期値は、得意先の支払条件による期限です"
                error={errors.dueDate}
              >
                <Input
                  {...fieldAria("dueDate", errors.dueDate, "hint")}
                  type="date"
                  className="w-40"
                  value={values.dueDate}
                  onChange={({ target }) => setValues({ ...values, dueDate: target.value })}
                />
              </FormField>
              <FormField
                id="notes"
                label="備考"
                hint="請求書に印刷されます"
                error={errors.notes}
                className="min-w-60 flex-1"
              >
                <Input
                  {...fieldAria("notes", errors.notes, "hint")}
                  maxLength={500}
                  value={values.notes}
                  onChange={({ target }) => setValues({ ...values, notes: target.value })}
                />
              </FormField>
            </div>
            <div>
              <dl className="grid min-w-64 grid-cols-2 gap-x-8 gap-y-1 text-right text-sm tabular-nums">
                <dt className="text-muted-foreground">小計(税抜)</dt>
                <dd>{formatYen(tax.subtotal)}</dd>
                <dt className="text-muted-foreground">消費税</dt>
                <dd>{formatYen(tax.taxAmount)}</dd>
                <dt className="border-t pt-1 font-bold">請求額(税込)</dt>
                <dd className="border-t pt-1 font-bold" data-testid="invoice-total">
                  {formatYen(tax.totalAmount)}
                </dd>
              </dl>
              <Button type="submit" disabled={isPending || targets.length === 0} className="mt-3 w-full">
                {isPending ? <Loader2 className="animate-spin" /> : <FileCheck />}
                選択した{targets.length}件の売上を請求
              </Button>
            </div>
          </div>
        )}
      </Card>
    </form>
  );
}
