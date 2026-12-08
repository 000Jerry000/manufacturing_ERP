"use client";

import { ClipboardList, Loader2, ShoppingCart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { EmptyRow, SortableHead } from "@/components/common/list-controls";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TableHead } from "@/components/ui/table";
import { orderShortagesAction } from "@/features/purchase-orders/actions";
import { requestReorderAction } from "@/features/purchase-requests/actions";
import { URGENCY, type Urgency } from "@/features/replenishment/calc";
import { reorderSchema } from "@/features/replenishment/schema";
import type { ActionResult } from "@/lib/action-result";
import { formatYen } from "@/lib/format";
import { lineAmount, sum } from "@/lib/money";
import { useSend } from "@/lib/use-send";
import { cn } from "@/lib/utils";

export type SuggestionRow = {
  itemId: string;
  code: string;
  name: string;
  specification: string;
  unit: string;
  /** 取引中の標準仕入先 */
  supplier: string | null;
  onHand: string;
  allocated: string;
  planned: string;
  /** 発注残と、依頼中の数 */
  incoming: string;
  projected: string;
  safetyStock: string;
  reorderPoint: string;
  leadTimeDays: number;
  quantity: string;
  urgency: Urgency;
  reason: string;
  orderBy: string;
  arrival: string;
  /** 単価を見られない人には null */
  unitPrice: string | null;
};

type SuggestionFormProps = {
  title: string;
  rows: SuggestionRow[];
  empty: string;
  canRequest: boolean;
  canOrder: boolean;
  /** 指定すると、見出しから並べ替えられる */
  sorting?: { path: string; state: Record<string, string | number> & { sort: string; dir: string } };
  className?: string;
};

const quantitySchema = reorderSchema.shape.lines.element.shape.quantity;

/** 手配の提案から材料を選び、購買依頼か、仕入先ごとの発注書を作る */
export function SuggestionForm({ title, rows, empty, canRequest, canOrder, sorting, className }: SuggestionFormProps) {
  const router = useRouter();
  const send = useSend();
  const [isPending, startTransition] = useTransition();
  const canSelect = canRequest || canOrder;
  const selectable = rows.filter((row) => canRequest || row.supplier);
  // 期限まで余裕のあるものは、最初は選ばない
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(selectable.filter((row) => row.urgency !== "LATER").map((row) => row.itemId)),
  );
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const quantityOf = (row: SuggestionRow) => quantities[row.itemId] ?? row.quantity;
  // 手配すると一覧から消えるため、表示している行だけを対象にする
  const targets = selectable.filter((row) => selected.has(row.itemId));
  const orderable = targets.filter((row) => row.supplier);

  const amountOf = (row: SuggestionRow) => {
    const quantity = quantitySchema.safeParse(quantityOf(row));
    return row.unitPrice !== null && quantity.success ? lineAmount(quantity.data, row.unitPrice) : null;
  };
  const showPrice = rows.some((row) => row.unitPrice !== null);

  const toggle = (itemId: string) => {
    const next = new Set(selected);
    if (!next.delete(itemId)) next.add(itemId);
    setSelected(next);
  };

  const submit = <T,>(
    lines: SuggestionRow[],
    action: (input: { lines: { itemId: string; quantity: string }[] }) => Promise<ActionResult<T>>,
    onSuccess: (data: T) => void,
  ) =>
    startTransition(async () => {
      const result = await send(action, {
        lines: lines.map((row) => ({ itemId: row.itemId, quantity: quantityOf(row) })),
      });
      if (result.ok) return onSuccess(result.data);
      const [field, message] = Object.entries(result.fieldErrors ?? {})[0] ?? [];
      const row = lines[Number(field?.split(".")[1])];
      toast.error(row ? `${row.code} ${row.name}: ${message}` : result.error);
    });

  const onRequest = () =>
    submit(targets, requestReorderAction, (request) => {
      toast.success(`購買依頼を作成しました(${request.number})。内容を確認して承認を申請してください。`);
      router.push(`/purchase-requests/${request.id}`);
    });

  const onOrder = () =>
    submit(orderable, orderShortagesAction, (orders) => {
      const numbers = orders.map((order) => order.number).join("、");
      toast.success(`発注を${orders.length}件作成しました(${numbers})。内容を確認して承認を申請してください。`);
      router.push(orders.length === 1 ? `/purchase-orders/${orders[0]!.id}` : "/purchase-orders?status=DRAFT");
    });

  const head = (label: string, sortKey: string, align?: "right") =>
    sorting ? (
      <SortableHead pathname={sorting.path} state={sorting.state} sortKey={sortKey} align={align}>
        {label}
      </SortableHead>
    ) : (
      <TableHead className={align && "text-right"}>{label}</TableHead>
    );

  return (
    <section className={cn("overflow-hidden rounded-lg border bg-card shadow-panel", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-bold">
          {title}({rows.length}件)
        </h2>
        {canSelect && rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {showPrice && (
              <p className="mr-2 text-sm text-muted-foreground">
                選択した材料の見込み
                <span className="ml-2 font-bold text-foreground tabular-nums">
                  {formatYen(sum(targets.flatMap((row) => amountOf(row) ?? [])))}
                </span>
              </p>
            )}
            {canRequest && (
              <Button
                type="button"
                variant={canOrder ? "outline" : "default"}
                disabled={isPending || targets.length === 0}
                onClick={onRequest}
              >
                {isPending ? <Loader2 className="animate-spin" /> : <ClipboardList />}
                選択した{targets.length}件の購買依頼を作成
              </Button>
            )}
            {canOrder && (
              <Button type="button" disabled={isPending || orderable.length === 0} onClick={onOrder}>
                {isPending ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
                選択した{orderable.length}件の発注を作成
              </Button>
            )}
          </div>
        )}
      </div>
      <FormTable>
        <FormHead>
          {canSelect && (
            <TableHead className="w-10 min-w-10">
              <Checkbox
                aria-label="すべての材料を選択"
                checked={targets.length > 0 && targets.length === selectable.length}
                onCheckedChange={(checked) =>
                  setSelected(new Set(checked === true ? selectable.map((row) => row.itemId) : []))
                }
              />
            </TableHead>
          )}
          {head("材料と標準仕入先", "code")}
          <TableHead className="text-right">手持ち・引当</TableHead>
          <TableHead className="text-right">入荷・計画の予定</TableHead>
          <TableHead className="text-right">見込み・発注点</TableHead>
          {head("発注の期限", "orderBy")}
          <TableHead className={cn("text-right", canSelect && "w-32 min-w-32")}>手配する数</TableHead>
          {showPrice && head("見込みの金額", "amount", "right")}
        </FormHead>
        <FormBody>
          {rows.length === 0 && <EmptyRow colSpan={8}>{empty}</EmptyRow>}
          {rows.map((row) => {
            const { label, tone } = URGENCY[row.urgency];
            const amount = amountOf(row);
            return (
              <FormRow key={row.itemId}>
                {canSelect && (
                  <FormCell span="corner">
                    <Checkbox
                      aria-label={`${row.code} ${row.name}を選択`}
                      checked={targets.includes(row)}
                      disabled={!selectable.includes(row)}
                      onCheckedChange={() => toggle(row.itemId)}
                    />
                  </FormCell>
                )}
                <FormCell span="main">
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                  <p className="text-xs text-muted-foreground">
                    {row.supplier ?? <span className="text-destructive">標準仕入先が未登録</span>}(調達 {row.leadTimeDays}
                    日)
                  </p>
                </FormCell>
                <FormCell label="手持ち・引当" className="text-right">
                  <Quantity value={row.onHand} unit={row.unit} />
                  <p className="text-xs text-muted-foreground">
                    引当 <Quantity value={row.allocated} unit={row.unit} />
                  </p>
                </FormCell>
                <FormCell label="入荷・計画の予定" className="text-right">
                  <Quantity value={row.incoming} unit={row.unit} />
                  <p className="text-xs text-muted-foreground">
                    計画で使う <Quantity value={row.planned} unit={row.unit} />
                  </p>
                </FormCell>
                <FormCell label="見込み・発注点" className="text-right">
                  <Quantity value={row.projected} unit={row.unit} className="font-bold" />
                  <p className="text-xs text-muted-foreground">
                    発注点 <Quantity value={row.reorderPoint} unit={row.unit} />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    安全在庫 <Quantity value={row.safetyStock} unit={row.unit} />
                  </p>
                </FormCell>
                <FormCell label="発注の期限">
                  <span className="inline-flex items-center gap-2">
                    {row.orderBy}
                    <StatusBadge tone={tone}>{label}</StatusBadge>
                  </span>
                  <p className="text-xs text-muted-foreground">{row.reason}</p>
                  {row.urgency === "LATE" && (
                    <p className="text-xs text-muted-foreground">いま発注すると{row.arrival}に入荷</p>
                  )}
                </FormCell>
                <FormCell label="手配する数" className="text-right">
                  {canSelect ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label={`${row.code}の手配する数`}
                        inputMode="decimal"
                        className="h-8 text-right tabular-nums"
                        value={quantityOf(row)}
                        disabled={!selectable.includes(row)}
                        onChange={(event) => setQuantities({ ...quantities, [row.itemId]: event.target.value })}
                      />
                      <span className="w-6 shrink-0 text-xs text-muted-foreground">{row.unit}</span>
                    </div>
                  ) : (
                    <Quantity value={row.quantity} unit={row.unit} className="font-bold" />
                  )}
                </FormCell>
                {showPrice && (
                  <FormCell label="見込みの金額" className="text-right tabular-nums">
                    {amount ? formatYen(amount) : "–"}
                  </FormCell>
                )}
              </FormRow>
            );
          })}
        </FormBody>
      </FormTable>
    </section>
  );
}
