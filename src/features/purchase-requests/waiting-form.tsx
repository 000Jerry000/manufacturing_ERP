"use client";

import { Loader2, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { EmptyRow, SortableHead } from "@/components/common/list-controls";
import { LookupSelect } from "@/components/common/lookup-select";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TableHead } from "@/components/ui/table";
import { lookupSuppliersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { orderRequestLinesAction } from "@/features/purchase-requests/actions";
import { formatYen } from "@/lib/format";
import { useSend } from "@/lib/use-send";

export type WaitingRow = {
  id: string;
  requestId: string;
  requestNumber: string;
  requestedBy: string;
  purpose: string;
  itemCode: string;
  name: string;
  specification: string;
  quantity: string;
  unit: string;
  /** 金額を見られない人には null */
  amount: string | null;
  desiredDate: string;
  isLate: boolean;
  supplier: LookupOption | null;
};

type WaitingFormProps = {
  rows: WaitingRow[];
  canOrder: boolean;
  sorting: { path: string; state: Record<string, string | number> & { sort: string; dir: string } };
};

/** 承認された依頼の明細を選び、仕入先ごとにまとめた発注書を作る */
export function WaitingForm({ rows, canOrder, sorting }: WaitingFormProps) {
  const router = useRouter();
  const send = useSend();
  const [isPending, startTransition] = useTransition();
  const [suppliers, setSuppliers] = useState<Record<string, LookupOption | null>>({});
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(rows.filter((row) => row.supplier).map((row) => row.id)),
  );
  const supplierOf = (row: WaitingRow) => (row.id in suppliers ? suppliers[row.id]! : row.supplier);
  const targets = rows.filter((row) => selected.has(row.id));
  const supplierCount = new Set(targets.map((row) => supplierOf(row)?.id)).size;
  const missing = targets.find((row) => !supplierOf(row));
  const showPrice = rows.some((row) => row.amount !== null);

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const onOrder = () => {
    if (missing) {
      toast.error(`${missing.requestNumber} ${missing.name}: 発注する仕入先を選択してください`);
      return;
    }
    startTransition(async () => {
      const result = await send(orderRequestLinesAction, {
        lines: targets.map((row) => ({ id: row.id, supplierId: supplierOf(row)!.id })),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const numbers = result.data.map((order) => order.number).join("、");
      toast.success(`発注を${result.data.length}件作成しました(${numbers})。単価と納期を確認して承認を申請してください。`);
      router.push(
        result.data.length === 1 ? `/purchase-orders/${result.data[0]!.id}` : "/purchase-orders?status=DRAFT",
      );
    });
  };

  return (
    <section className="overflow-hidden rounded-lg border bg-card shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-bold">発注を待っている明細({rows.length}件)</h2>
        {canOrder && rows.length > 0 && (
          <Button type="button" disabled={isPending || targets.length === 0} onClick={onOrder}>
            {isPending ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
            選択した{targets.length}件を発注にする
            {targets.length > 0 && !missing && `(${supplierCount}社)`}
          </Button>
        )}
      </div>
      <FormTable>
        <FormHead>
          {canOrder && (
            <TableHead className="w-10 min-w-10">
              <Checkbox
                aria-label="すべての明細を選択"
                checked={rows.length > 0 && targets.length === rows.length}
                onCheckedChange={(checked) =>
                  setSelected(new Set(checked === true ? rows.map((row) => row.id) : []))
                }
              />
            </TableHead>
          )}
          <SortableHead pathname={sorting.path} state={sorting.state} sortKey="number">
            依頼番号
          </SortableHead>
          <TableHead>材料・品名</TableHead>
          <TableHead>使い道・理由</TableHead>
          <TableHead className="text-right">数量</TableHead>
          {showPrice && <TableHead className="text-right">見込みの金額</TableHead>}
          <SortableHead pathname={sorting.path} state={sorting.state} sortKey="desiredDate">
            希望納期
          </SortableHead>
          <TableHead className={canOrder ? "w-64 min-w-56" : undefined}>
            {canOrder ? "発注する仕入先" : "希望の仕入先"}
          </TableHead>
        </FormHead>
        <FormBody>
          {rows.length === 0 && <EmptyRow colSpan={8}>発注を待っている購買依頼はありません。</EmptyRow>}
          {rows.map((row) => (
            <FormRow key={row.id}>
              {canOrder && (
                <FormCell span="corner">
                  <Checkbox
                    aria-label={`${row.requestNumber} ${row.name}を選択`}
                    checked={selected.has(row.id)}
                    onCheckedChange={(checked) => toggle(row.id, checked === true)}
                  />
                </FormCell>
              )}
              <FormCell span="main">
                <Link
                  href={`/purchase-requests/${row.requestId}`}
                  className="font-medium text-link hover:underline"
                >
                  {row.requestNumber}
                </Link>
                <p className="text-xs text-muted-foreground">{row.requestedBy}</p>
              </FormCell>
              <FormCell label="材料・品名">
                {row.itemCode && <span className="mr-2 tabular-nums">{row.itemCode}</span>}
                {row.name}
                <p className="text-xs text-muted-foreground">{row.specification}</p>
              </FormCell>
              <FormCell label="使い道・理由" span="wide">{row.purpose}</FormCell>
              <FormCell label="数量" className="text-right">
                <Quantity value={row.quantity} unit={row.unit} />
              </FormCell>
              {showPrice && (
                <FormCell label="見込みの金額" className="text-right tabular-nums">
                  {row.amount && formatYen(row.amount)}
                </FormCell>
              )}
              <FormCell label="希望納期">
                {row.desiredDate}
                {row.isLate && <p className="text-xs text-destructive">調達日数では間に合わない見込み</p>}
              </FormCell>
              <FormCell label={canOrder ? "発注する仕入先" : "希望の仕入先"} span="wide">
                {canOrder ? (
                  <LookupSelect
                    aria-label={`${row.requestNumber} ${row.name}の仕入先`}
                    value={supplierOf(row)}
                    load={(query) => lookupSuppliersAction({ query })}
                    onChange={(option) => {
                      setSuppliers({ ...suppliers, [row.id]: option });
                      if (option) toggle(row.id, true);
                    }}
                  />
                ) : (
                  (row.supplier?.name ?? "–")
                )}
              </FormCell>
            </FormRow>
          ))}
        </FormBody>
      </FormTable>
    </section>
  );
}
