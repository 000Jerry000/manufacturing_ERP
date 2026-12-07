"use client";

import { Loader2, ShoppingCart } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { toast } from "sonner";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { orderShortagesAction } from "@/features/purchase-orders/actions";

export type ShortageRow = {
  itemId: string;
  code: string;
  name: string;
  unit: string;
  supplier: string | null;
  onHand: string;
  demand: string;
  onOrder: string;
  safetyStock: string;
  shortage: string;
  suggested: string;
  needDate: string;
  /** 調達日数を考えると、使う日に間に合わない */
  isLate: boolean;
};

/** 不足している材料を選び、仕入先ごとの発注書を作る */
export function ShortageForm({ rows, canOrder }: { rows: ShortageRow[]; canOrder: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const orderable = rows.filter((row) => row.supplier);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(orderable.map((row) => row.itemId)));
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const quantityOf = (row: ShortageRow) => quantities[row.itemId] ?? row.suggested;
  // 発注を作ると一覧から消えるため、表示している行だけを対象にする
  const targets = orderable.filter((row) => selected.has(row.itemId));

  const toggle = (itemId: string) => {
    const next = new Set(selected);
    if (!next.delete(itemId)) next.add(itemId);
    setSelected(next);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await orderShortagesAction({
        lines: targets.map((row) => ({ itemId: row.itemId, quantity: quantityOf(row) })),
      });
      if (!result.ok) {
        const [field, message] = Object.entries(result.fieldErrors ?? {})[0] ?? [];
        const row = targets[Number(field?.split(".")[1])];
        toast.error(row ? `${row.code} ${row.name}: ${message}` : result.error);
        return;
      }
      const numbers = result.data.map((order) => order.number).join("、");
      toast.success(`発注を${result.data.length}件作成しました(${numbers})。内容を確認して承認を申請してください。`);
      router.push(
        result.data.length === 1 ? `/purchase-orders/${result.data[0]!.id}` : "/purchase-orders?status=DRAFT",
      );
    });
  };

  return (
    <form onSubmit={onSubmit}>
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 py-3">
          <CardTitle>不足する材料({rows.length}件)</CardTitle>
          {canOrder && rows.length > 0 && (
            <Button type="submit" disabled={isPending || targets.length === 0}>
              {isPending ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
              選択した{targets.length}件の発注を作成
            </Button>
          )}
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              {canOrder && (
                <TableHead className="w-10 min-w-10">
                  <Checkbox
                    aria-label="すべての材料を選択"
                    checked={targets.length > 0 && targets.length === orderable.length}
                    onCheckedChange={(checked) =>
                      setSelected(new Set(checked === true ? orderable.map((row) => row.itemId) : []))
                    }
                  />
                </TableHead>
              )}
              <TableHead>材料</TableHead>
              <TableHead>仕入先</TableHead>
              <TableHead className="text-right">手持ち</TableHead>
              <TableHead className="text-right">使う予定</TableHead>
              <TableHead className="text-right">発注残</TableHead>
              <TableHead className="text-right">安全在庫</TableHead>
              <TableHead className="text-right">不足</TableHead>
              <TableHead>使う日</TableHead>
              {canOrder && <TableHead className="w-36 min-w-36 text-right">発注数</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={10} className="h-24 text-center text-muted-foreground">
                  不足する材料はありません。
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.itemId}>
                {canOrder && (
                  <TableCell>
                    <Checkbox
                      aria-label={`${row.code} ${row.name}を選択`}
                      checked={!!row.supplier && selected.has(row.itemId)}
                      disabled={!row.supplier}
                      onCheckedChange={() => toggle(row.itemId)}
                    />
                  </TableCell>
                )}
                <TableCell>
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                </TableCell>
                <TableCell className={row.supplier ? undefined : "text-destructive"}>
                  {row.supplier ?? "標準仕入先が未登録"}
                </TableCell>
                <TableCell className="text-right">
                  <Quantity value={row.onHand} unit={row.unit} />
                </TableCell>
                <TableCell className="text-right">
                  <Quantity value={row.demand} unit={row.unit} />
                </TableCell>
                <TableCell className="text-right">
                  <Quantity value={row.onOrder} unit={row.unit} />
                </TableCell>
                <TableCell className="text-right">
                  <Quantity value={row.safetyStock} unit={row.unit} />
                </TableCell>
                <TableCell className="text-right">
                  <Quantity value={row.shortage} unit={row.unit} className="font-bold text-destructive" />
                </TableCell>
                <TableCell>
                  {row.needDate || "–"}
                  {row.isLate && <span className="ml-2 text-xs text-destructive">調達が間に合わない見込み</span>}
                </TableCell>
                {canOrder && (
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label={`${row.code}の発注数`}
                        inputMode="decimal"
                        className="h-8 text-right tabular-nums"
                        value={quantityOf(row)}
                        disabled={!row.supplier}
                        onChange={(event) => setQuantities({ ...quantities, [row.itemId]: event.target.value })}
                      />
                      <span className="w-6 shrink-0 text-xs text-muted-foreground">{row.unit}</span>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </form>
  );
}
