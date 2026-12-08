"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Save } from "lucide-react";
import { useState, useTransition } from "react";
import { type Control, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { UnsavedGuard } from "@/components/common/unsaved-guard";
import { LookupSelect } from "@/components/common/lookup-select";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TableHead } from "@/components/ui/table";
import { lookupStocktakeItemsAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { addStocktakeItemAction, saveStocktakeCountsAction } from "@/features/stocktakes/actions";
import { type StocktakeCountFormValues, stocktakeCountSchema } from "@/features/stocktakes/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { formatDecimal } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { useSend } from "@/lib/use-send";
import { cn } from "@/lib/utils";

export type CountRow = {
  id: string;
  code: string;
  name: string;
  unit: string;
  book: string;
  /** 製品だけ。帳簿にないロットは「新しいロット」 */
  lot: string;
  location: string;
};

/** 入力欄の呼び名。製品は、ロット番号まで示す */
const labelOf = (row: CountRow) => [row.code, row.lot].filter(Boolean).join(" ");

const searchTextOf = (row: CountRow) =>
  `${row.code} ${row.name} ${row.lot} ${row.location}`.normalize("NFKC").toLowerCase();

type CountFormProps = { values: StocktakeCountFormValues; rows: CountRow[] };

/** 実棚数を入力する表。何回かに分けて保存できる */
export function CountForm({ values, rows }: CountFormProps) {
  // 保存や品目の追加で内容が変わったら、入力欄も最新にする
  const send = useSend();
  const form = useForm({ resolver: zodResolver(stocktakeCountSchema, undefined, { raw: true }), values });
  const { control, formState } = form;
  const [query, setQuery] = useState("");
  const text = query.normalize("NFKC").trim().toLowerCase();
  const lines = useWatch({ control, name: "lines" });
  const counted = lines.filter((line) => line.countedQuantity !== "").length;

  const onSubmit = form.handleSubmit(async (input) => {
    const result = await send(saveStocktakeCountsAction, input);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("実棚数を保存しました");
  });

  return (
    <Card className="mt-4 gap-0 overflow-hidden py-0">
      <UnsavedGuard when={formState.isDirty && !formState.isSubmitting} />
      <form onSubmit={onSubmit} noValidate>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 py-3">
          <CardTitle>
            実棚数の入力({rows.length}件のうち {counted}件)
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="品目・ロット・棚番で絞り込む"
              placeholder="品目・ロット・棚番で絞り込む"
              className="w-64"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              // 絞り込みの確定で、フォームを送信しない
              onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            />
            <Button type="submit" disabled={!formState.isDirty || formState.isSubmitting}>
              {formState.isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
              入力を保存
            </Button>
          </div>
        </CardHeader>
        <FormTable>
          <FormHead>
            <TableHead>棚番</TableHead>
            <TableHead className="min-w-52">品目</TableHead>
            <TableHead className="text-right">帳簿数</TableHead>
            <TableHead className="w-36 min-w-32">実棚数</TableHead>
            <TableHead className="text-right">差異</TableHead>
            <TableHead className="min-w-56">差異の理由</TableHead>
          </FormHead>
          <FormBody>
            {rows.map((row, index) => (
              <FormRow
                key={row.id}
                className={cn(
                  // 入力した内容を失わないよう、絞り込みでは行を隠すだけにする
                  text && !searchTextOf(row).includes(text) && "hidden!",
                )}
              >
                <FormCell label="棚番" className="pt-3.5 tabular-nums">{row.location || "–"}</FormCell>
                <FormCell span="main" className="pt-3.5 whitespace-normal">
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                  {row.lot && <span className="block text-xs text-muted-foreground">ロット {row.lot}</span>}
                </FormCell>
                <FormCell label="帳簿数" className="pt-3.5 text-right">
                  <Quantity value={row.book} unit={row.unit} />
                </FormCell>
                <FormCell label="実棚数">
                  <CellInput
                    control={control}
                    name={`lines.${index}.countedQuantity`}
                    label={`${labelOf(row)}の実棚数`}
                    numeric
                  />
                </FormCell>
                <FormCell label="差異" className="pt-3.5 text-right">
                  <Difference control={control} index={index} row={row} />
                </FormCell>
                <FormCell label="差異の理由" span="wide">
                  <CellInput control={control} name={`lines.${index}.reason`} label={`${labelOf(row)}の差異の理由`} />
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
      </form>
      <AddItem id={values.id} version={values.version} isDirty={formState.isDirty} />
    </Card>
  );
}

function Difference({ control, index, row }: { control: Control<StocktakeCountFormValues>; index: number; row: CountRow }) {
  const value = useWatch({ control, name: `lines.${index}.countedQuantity` });
  const counted = value.normalize("NFKC").replaceAll(",", "").trim();
  if (!/^\d+(\.\d+)?$/.test(counted)) return <span className="text-muted-foreground">–</span>;
  const difference = toDecimal(counted).sub(toDecimal(row.book));
  return (
    <span className={cn("tabular-nums", difference.isZero() ? "text-muted-foreground" : "font-bold text-destructive")}>
      {difference.gt(0) && "+"}
      {formatDecimal(difference)}
    </span>
  );
}

/** 一覧にない品目の現物があるとき */
function AddItem({ id, version, isDirty }: { id: string; version: number; isDirty: boolean }) {
  const send = useSend();
  const [item, setItem] = useState<LookupOption | null>(null);
  const [isPending, startTransition] = useTransition();
  const add = () =>
    startTransition(async () => {
      const result = await send(addStocktakeItemAction, { id, version, itemId: item?.id ?? "" });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`「${item?.code} ${item?.name}」を加えました`);
      setItem(null);
    });
  return (
    <div className="flex flex-wrap items-center gap-2 border-t p-4">
      <LookupSelect
        aria-label="追加する品目"
        placeholder="一覧にない品目を選ぶ"
        className="w-72"
        value={item}
        onChange={setItem}
        load={(query) => lookupStocktakeItemsAction({ query })}
      />
      <Button type="button" variant="outline" disabled={!item || isDirty || isPending} onClick={add}>
        {isPending ? <Loader2 className="animate-spin" /> : <Plus />}
        品目を追加
      </Button>
      <p className="text-xs text-muted-foreground">
        {isDirty ? "先に、入力した実棚数を保存してください。" : "帳簿にない品目や、始めたあとに入庫した製品のロットを加えます。"}
      </p>
    </div>
  );
}
