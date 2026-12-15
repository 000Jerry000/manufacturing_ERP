"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type Control, useController, useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { CellInput, CellSelect } from "@/components/common/cell-input";
import { CellError } from "@/components/common/lines-editor";
import { LookupSelect } from "@/components/common/lookup-select";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { lookupEmployeesAction, lookupSuppliersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import {
  EMPTY_STEP,
  type ProcessOption,
  STEP_TYPE_LABELS,
  type StepValues,
  defaultsOf,
} from "@/features/process-steps/schema";
import { optionsOf } from "@/lib/fields";
import { cn } from "@/lib/utils";

/** フォームの中で、工程の配列を置く場所。見積では明細ごとに、指示書では 1 つだけ持つ */
export type StepsPath = "steps" | `lines.${number}.processes`;

/** 場所を実行時に決めるため、入力欄の部品には、steps に置いたものとして渡す */
type StepsForm = { steps: StepValues[] };
type Field<Key extends keyof StepValues> = `steps.${number}.${Key}`;

type StepsEditorProps = {
  path: StepsPath;
  processes: ProcessOption[];
  /** 登録済みの工程の外注先と担当者。ID から表示名を引くために渡す */
  suppliers: LookupOption[];
  employees?: LookupOption[];
  unit: string;
  /** 読み上げ用の、工程の前に付ける言葉(「1行目の」など) */
  labelPrefix?: string;
  /** 見積では時間単価と計算した金額を、指示書では担当者と注意点を入力する */
  mode: "quote" | "instruction";
  amountOf?: (index: number) => ReactNode;
};

/** 工程の入力。社内と外注を行ごとに切り替えると、入力する項目も変わる */
export function StepsEditor({ path, processes, unit, labelPrefix = "", mode, amountOf, ...options }: StepsEditorProps) {
  const form = useFormContext();
  const control = form.control as unknown as Control<StepsForm>;
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: path as "steps",
  });

  return (
    <div>
      <ol className="grid gap-2">
        {fields.map((field, index) => (
          <StepRow
            key={field.id}
            control={control}
            path={path}
            index={index}
            label={`${labelPrefix}工程${index + 1}`}
            processes={processes}
            unit={unit}
            mode={mode}
            amount={amountOf?.(index)}
            {...options}
            controls={
              <>
                <StepButton
                  label={`${labelPrefix}工程${index + 1}を上へ移動`}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp />
                </StepButton>
                <StepButton
                  label={`${labelPrefix}工程${index + 1}を下へ移動`}
                  disabled={index === fields.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown />
                </StepButton>
                <StepButton label={`${labelPrefix}工程${index + 1}を削除`} onClick={() => remove(index)}>
                  <Trash2 />
                </StepButton>
              </>
            }
          />
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={fields.length > 0 ? "mt-2.5" : undefined}
        onClick={() => append(EMPTY_STEP, { shouldFocus: false })}
      >
        <Plus />
        工程を追加
      </Button>
    </div>
  );
}

function StepButton({
  label,
  children,
  ...props
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
      {children}
    </Button>
  );
}

type StepRowProps = Pick<StepsEditorProps, "path" | "processes" | "suppliers" | "employees" | "unit" | "mode"> & {
  control: Control<StepsForm>;
  index: number;
  label: string;
  amount?: ReactNode;
  controls: ReactNode;
};

/** 幅が足りるときは 1 行に並べる。外注先、担当者、注意点を広げ、ほかの欄の位置は行の間でそろえる */
const WIDE_COLUMNS = {
  quote: {
    internal:
      "@min-[44rem]:grid-cols-[1.5rem_minmax(0,1.5fr)_5.5rem_repeat(3,minmax(0,1fr))_minmax(5rem,0.9fr)_6rem]",
    outsourced:
      "@min-[44rem]:grid-cols-[1.5rem_minmax(0,1.5fr)_5.5rem_minmax(0,1.6fr)_repeat(2,minmax(0,0.7fr))_minmax(5rem,0.9fr)_6rem]",
  },
  instruction: {
    internal:
      "@min-[44rem]:grid-cols-[1.5rem_minmax(0,1.1fr)_5.5rem_repeat(2,minmax(0,0.6fr))_minmax(0,1.5fr)_minmax(0,1.6fr)_6rem]",
    outsourced:
      "@min-[44rem]:grid-cols-[1.5rem_minmax(0,1.1fr)_5.5rem_minmax(0,1.5fr)_repeat(2,minmax(0,0.6fr))_minmax(0,1.6fr)_6rem]",
  },
};

/** 幅が足りないときは、名前や文章の欄だけを 1 行に 1 つずつ置く */
const NAME_CELL = "col-span-2 @min-[44rem]:col-span-1";

function StepRow({
  control,
  path,
  index,
  label,
  processes,
  suppliers,
  employees,
  unit,
  mode,
  amount,
  controls,
}: StepRowProps) {
  const { setValue } = useFormContext();
  const at = <Key extends keyof StepValues>(key: Key) => `${path}.${index}.${key}` as Field<Key>;
  const {
    field: { ref: processRef, value: processId, onChange: setProcess },
    fieldState: processState,
  } = useController({ control, name: at("processId") });
  const type = useWatch({ control, name: at("type") });
  const isOutsourced = type === "OUTSOURCED";

  const onSelect = (id: string) => {
    setProcess(id);
    const option = processes.find((row) => row.id === id);
    if (!option) return;
    for (const [key, value] of Object.entries(defaultsOf(option))) setValue(at(key as keyof StepValues), value);
  };

  return (
    <li
      aria-label={label}
      className={cn(
        "grid grid-cols-2 items-start gap-x-2.5 gap-y-2 rounded-md border bg-card px-3 py-2.5 [&_[role=combobox]]:h-8 [&_[role=combobox]]:px-2 [&_[role=combobox]]:text-[13px] [&_input]:h-8 [&_input]:px-2 [&_input]:text-[13px]",
        WIDE_COLUMNS[mode][isOutsourced ? "outsourced" : "internal"],
      )}
    >
      <span className="col-span-2 text-xs font-bold text-muted-foreground tabular-nums @min-[44rem]:col-span-1 @min-[44rem]:pt-6 @min-[44rem]:text-right">
        {index + 1}
      </span>
      <Cell label="工程">
        <Select value={processId} onValueChange={onSelect}>
          <SelectTrigger
            ref={processRef}
            aria-label={label}
            aria-invalid={processState.invalid || undefined}
            className="w-full"
          >
            <SelectValue placeholder="選択してください" />
          </SelectTrigger>
          <SelectContent>
            {processes.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CellError message={processState.error?.message} />
      </Cell>
      <Cell label="区分">
        <CellSelect
          control={control}
          name={at("type")}
          label={`${label}の区分`}
          options={optionsOf(STEP_TYPE_LABELS)}
        />
      </Cell>
      {isOutsourced ? (
        <>
          <Cell label="外注先" className={NAME_CELL}>
            <ReferenceSelect
              control={control}
              name={at("supplierId")}
              label={`${label}の外注先`}
              options={[...suppliers, ...processes.flatMap((option) => option.supplier ?? [])]}
              load={(query) => lookupSuppliersAction({ query })}
            />
          </Cell>
          <Cell label={`外注単価(円/${unit})`}>
            <CellInput control={control} name={at("outsourceUnitPrice")} label={`${label}の外注単価`} numeric />
          </Cell>
          <Cell label="外注日数">
            <CellInput control={control} name={at("outsourceDays")} label={`${label}の外注日数`} numeric />
          </Cell>
        </>
      ) : (
        <>
          <Cell label="段取り(分)">
            <CellInput control={control} name={at("setupMinutes")} label={`${label}の段取り時間`} numeric />
          </Cell>
          <Cell label={`加工(分/${unit})`}>
            <CellInput control={control} name={at("runMinutes")} label={`${label}の加工時間`} numeric />
          </Cell>
          {mode === "quote" ? (
            <Cell label="時間単価(円/時)">
              <CellInput control={control} name={at("hourlyRate")} label={`${label}の時間単価`} numeric />
            </Cell>
          ) : (
            <Cell label="担当者" className={NAME_CELL}>
              <ReferenceSelect
                control={control}
                name={at("assigneeId")}
                label={`${label}の担当者`}
                options={employees ?? []}
                load={(query) => lookupEmployeesAction({ query })}
              />
            </Cell>
          )}
        </>
      )}
      {mode === "quote" ? (
        <Cell label="金額" className="text-right">
          <p className="h-8 leading-8 tabular-nums" data-testid={`${path}.${index}.amount`}>
            {amount}
          </p>
        </Cell>
      ) : (
        <Cell label="作業の注意点" className={NAME_CELL}>
          <CellInput control={control} name={at("notes")} label={`${label}の注意点`} />
        </Cell>
      )}
      <div className="col-span-2 flex items-end justify-end self-stretch @min-[44rem]:col-span-1 @min-[44rem]:items-start @min-[44rem]:pt-5">
        {controls}
      </div>
    </li>
  );
}

const Cell = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <div className={cn("min-w-0", className)}>
    <p aria-hidden="true" className="mb-0.5 truncate text-[11px] leading-4 text-muted-foreground">
      {label}
    </p>
    {children}
  </div>
);

type ReferenceSelectProps = {
  control: Control<StepsForm>;
  name: Field<"supplierId" | "assigneeId">;
  label: string;
  options: LookupOption[];
  load: Parameters<typeof LookupSelect<LookupOption>>[0]["load"];
};

/** 外注先と担当者。工程を選んだときに外から値が変わるため、表示名は値の ID から求める */
function ReferenceSelect({ control, name, label, options, load }: ReferenceSelectProps) {
  const {
    field: { ref, value: id, onChange },
    fieldState,
  } = useController({ control, name });
  const [picked, setPicked] = useState<LookupOption | null>(null);
  const value = [picked, ...options].find((option) => option && option.id === id) ?? null;
  return (
    <>
      <LookupSelect
        ref={ref}
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        value={value}
        load={load}
        clearable
        placeholder="未定"
        onChange={(option) => {
          setPicked(option);
          onChange(option?.id ?? "");
        }}
      />
      <CellError message={fieldState.error?.message} />
    </>
  );
}
