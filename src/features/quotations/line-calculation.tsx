"use client";

import { Calculator, ChevronDown, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { CellInput } from "@/components/common/cell-input";
import { Button } from "@/components/ui/button";
import type { LookupOption } from "@/features/lookup/types";
import { loadProductStepsAction } from "@/features/process-steps/actions";
import { calculateLine, toQuoteStep } from "@/features/process-steps/calculation";
import { EMPTY_STEP, type ProcessOption } from "@/features/process-steps/schema";
import { StepsEditor } from "@/features/process-steps/steps-editor";
import { type LineValues, salesLineFields } from "@/lib/document-lines";
import { formatYen } from "@/lib/format";
import { cn } from "@/lib/utils";

type FormValues = { lines: LineValues[] };

type LineCalculationProps = {
  index: number;
  processes: ProcessOption[];
  suppliers: LookupOption[];
  profitRate: number;
  /** 工程ごとに計算することを前提に、はじめから開いておく */
  isPrimary: boolean;
};

/** 読み取れない値は 0 として計算する */
const readDecimal = (value: string | undefined) => {
  const parsed = salesLineFields.unitPrice.safeParse(value || "0");
  return parsed.success ? parsed.data : "0";
};

function calculate(line: LineValues) {
  const quantity = salesLineFields.quantity.safeParse(line.quantity);
  return calculateLine({
    quantity: quantity.success ? quantity.data : "0",
    materialUnitCost: readDecimal(line.materialUnitCost),
    profitRate: readDecimal(line.profitRate),
    steps: (line.processes ?? []).map(toQuoteStep),
  });
}

/**
 * 明細の下に開く、工程ごとの見積計算。
 * 計算した単価は、明細の単価にそのまま入る。単価を手で直した明細では、直した単価を残し、違いを示す。
 */
export function LineCalculation({ index, processes, suppliers, profitRate, isPrimary }: LineCalculationProps) {
  const row = index + 1;
  const { control, getValues, setValue } = useFormContext<FormValues>();
  const line = useWatch({ control, name: `lines.${index}` });
  const steps = line.processes ?? [];
  const [isOpen, setOpen] = useState(isPrimary || steps.length > 0);
  const [isLoading, startLoading] = useTransition();
  const result = calculate(line);
  const hasCalculation = result.cost.gt(0);
  const calculated = hasCalculation ? result.unitPrice.toString() : "";
  const isOverridden = hasCalculation && readDecimal(line.unitPrice) !== calculated;

  const applyPrice = () =>
    setValue(`lines.${index}.unitPrice`, calculated, {
      shouldDirty: true,
      shouldValidate: true,
    });

  // 計算した単価をそのまま使っている間は、工程や数量を変えるたびに単価も変える。手で直した単価は変えない
  const lastCalculated = useRef(calculated);
  const syncPrice = useEffectEvent(() => {
    const current = getValues(`lines.${index}.unitPrice`);
    const isAutomatic = current === "" || current === lastCalculated.current;
    if (calculated && isAutomatic && current !== calculated) applyPrice();
    lastCalculated.current = calculated;
  });
  useEffect(() => {
    syncPrice();
  }, [calculated]);

  const load = (itemId: string) =>
    startLoading(async () => {
      const loaded = await loadProductStepsAction({ id: itemId });
      if (!loaded.ok) return;
      const { steps: registered, materialUnitCost } = loaded.data;
      // 計算した単価に入れ替えるのは、工程を登録してある製品だけ。登録がなければ、標準販売単価を残す
      if (registered.length > 0) {
        setValue(`lines.${index}.unitPrice`, "");
        setValue(`lines.${index}.processes`, registered, { shouldDirty: true });
      }
      if (materialUnitCost && !getValues(`lines.${index}.materialUnitCost`)) {
        setValue(`lines.${index}.materialUnitCost`, materialUnitCost, {
          shouldDirty: true,
        });
      }
    });

  const isBlank = steps.every((step) => !step.processId);
  const open = () => {
    setOpen(true);
    if (line.profitRate === undefined || line.profitRate === "") {
      setValue(`lines.${index}.profitRate`, String(profitRate));
    }
    if (steps.length > 0) return;
    if (line.itemId) load(line.itemId);
    else setValue(`lines.${index}.processes`, [EMPTY_STEP]);
  };

  // 計算の欄を開いたまま製品を選んだときは、その製品の工程を読み込む
  const lastItem = useRef(line.itemId);
  const onItemChange = useEffectEvent((itemId: string) => {
    if (lastItem.current === itemId) return;
    lastItem.current = itemId;
    if (itemId && isOpen && isBlank) load(itemId);
  });
  useEffect(() => {
    onItemChange(line.itemId);
  }, [line.itemId]);

  if (!isOpen) {
    return (
      <div className="px-4 pb-2.5 @min-[58rem]:pl-11">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 text-link" onClick={open}>
          <Calculator />
          {row}行目を工程ごとに計算
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-label={`${row}行目の見積計算`}
      aria-busy={isLoading}
      className="@container mx-3 mb-3 rounded-lg border bg-muted/50 p-3 @min-[58rem]:ml-11"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-bold">
          <Calculator className="size-4 text-muted-foreground" aria-hidden="true" />
          工程ごとの見積計算
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {line.itemId && (
            <Button type="button" variant="ghost" size="sm" disabled={isLoading} onClick={() => load(line.itemId)}>
              <RotateCcw />
              製品の工程を読み込む
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (isBlank) setValue(`lines.${index}.processes`, []);
              setOpen(false);
            }}
          >
            <ChevronDown className="rotate-180" />
            閉じる
          </Button>
        </div>
      </div>
      <StepsEditor
        path={`lines.${index}.processes`}
        processes={processes}
        suppliers={suppliers}
        unit={line.unit}
        labelPrefix={`${row}行目の`}
        mode="quote"
        amountOf={(position) => formatYen(result.steps[position] ?? 0)}
      />
      <div className="mt-3 grid items-start gap-x-6 gap-y-3 @min-[44rem]:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-2.5 [&_input]:h-8">
          <div>
            <p aria-hidden="true" className="mb-0.5 text-[11px] leading-4 text-muted-foreground">
              材料費(円/{line.unit})
            </p>
            <CellInput
              control={control}
              name={`lines.${index}.materialUnitCost`}
              label={`${row}行目の材料費`}
              numeric
            />
          </div>
          <div>
            <p aria-hidden="true" className="mb-0.5 text-[11px] leading-4 text-muted-foreground">
              管理費と利益(%)
            </p>
            <CellInput
              control={control}
              name={`lines.${index}.profitRate`}
              label={`${row}行目の管理費と利益`}
              numeric
            />
          </div>
        </div>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-x-4 gap-y-1.5 text-right text-[13px]">
          <Amount label="社内加工費">{formatYen(result.internal)}</Amount>
          <Amount label="外注費">{formatYen(result.outsourced)}</Amount>
          <Amount label="材料費">{formatYen(result.material)}</Amount>
          <Amount label="管理費と利益">{formatYen(result.profit)}</Amount>
          <Amount label="合計" isTotal>
            {formatYen(result.total)}
          </Amount>
          <Amount label={`計算した単価(円/${line.unit})`} isTotal testId={`lines.${index}.calculated`}>
            {formatYen(result.unitPrice)}
          </Amount>
        </dl>
      </div>
      {isOverridden && (
        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2 text-[13px]">
          <p className="text-muted-foreground">明細の単価は、計算した単価と違います。</p>
          <Button type="button" variant="outline" size="sm" onClick={applyPrice}>
            計算した単価にする
          </Button>
        </div>
      )}
    </section>
  );
}

type AmountProps = {
  label: string;
  isTotal?: boolean;
  testId?: string;
  children: ReactNode;
};

const Amount = ({ label, isTotal, testId, children }: AmountProps) => (
  <div>
    <dt className="text-[11px] leading-4 text-muted-foreground">{label}</dt>
    <dd className={cn("tabular-nums", isTotal && "text-sm font-bold")} data-testid={testId}>
      {children}
    </dd>
  </div>
);
