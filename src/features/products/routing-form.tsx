"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type Control, useController, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, TextField } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { CellError } from "@/components/common/lines-editor";
import { EmptyRow } from "@/components/common/list-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableHead } from "@/components/ui/table";
import { updateRoutingAction } from "@/features/products/actions";
import { type RoutingFormValues, routingSchema } from "@/features/products/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type ProcessOption = { id: string; name: string; isOutsourced: boolean };

type RoutingFormProps = {
  product: { id: string; version: number; unit: string };
  processes: ProcessOption[];
  defaultValues: RoutingFormValues;
};

const EMPTY_STEP = {
  processId: "",
  setupMinutes: "0",
  runMinutes: "0",
  outsourceUnitPrice: "0",
  outsourceDays: "0",
  notes: "",
};

export function RoutingForm({ product, processes, defaultValues }: RoutingFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(routingSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const { fields, append, remove, move } = useFieldArray({ control, name: "steps" });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(updateRoutingAction, { id: product.id, version: product.version, values });
    if (!result.ok) return applyActionErrors(form, result);
    const { revision } = result.data;
    if (revision) toast.success(`工程順序の第${revision}版を登録しました`);
    else toast.info("内容が同じため、新しい版は作りませんでした");
    router.push(`/routings/${product.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel="工程を保存"
      cancelHref={`/routings/${product.id}`}
      className="max-w-7xl"
    >
      <FormSection title="変更の内容" description="保存すると新しい版になり、次に作る生産計画から使います。">
        <TextField control={control} name="notes" label="変更の理由" hint="改善の内容や、変えた理由" />
      </FormSection>
      <FormTable>
        <FormHead>
          <TableHead className="w-12 min-w-12 text-right">順</TableHead>
          <TableHead className="min-w-48">工程</TableHead>
          <TableHead className="w-28 min-w-28">段取り(分)</TableHead>
          <TableHead className="w-32 min-w-32">加工(分/{product.unit})</TableHead>
          <TableHead className="w-36 min-w-36">外注単価(円/{product.unit})</TableHead>
          <TableHead className="w-28 min-w-28">外注日数</TableHead>
          <TableHead className="min-w-36">作業の注意点</TableHead>
          <TableHead className="w-32 min-w-32">
            <span className="sr-only">行の操作</span>
          </TableHead>
        </FormHead>
        <FormBody>
          {fields.length === 0 && (
            <EmptyRow colSpan={8}>工程が登録されていません。「工程を追加」から、作業する順に登録してください。</EmptyRow>
          )}
          {fields.map((field, index) => (
            <StepRow
              key={field.id}
              control={control}
              index={index}
              processes={processes}
              isLast={index === fields.length - 1}
              onMove={(to) => move(index, to)}
              onRemove={() => remove(index)}
            />
          ))}
        </FormBody>
      </FormTable>
      <div className="border-y p-4">
        <Button type="button" variant="outline" onClick={() => append(EMPTY_STEP, { shouldFocus: false })}>
          <Plus />
          工程を追加
        </Button>
      </div>
    </EntityForm>
  );
}

type StepRowProps = {
  control: Control<RoutingFormValues>;
  index: number;
  processes: ProcessOption[];
  isLast: boolean;
  onMove: (to: number) => void;
  onRemove: () => void;
};

function StepRow({ control, index, processes, isLast, onMove, onRemove }: StepRowProps) {
  const row = index + 1;
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name: `steps.${index}.processId` });
  const processId = useWatch({ control, name: `steps.${index}.processId` });
  const selected = processes.find((option) => option.id === processId);
  const isOutsourced = selected?.isOutsourced ?? false;
  const cell = { control, index };

  return (
    <FormRow>
      <FormCell span="main" className="pt-3.5 text-right tabular-nums">
        {row}
        <span className="hidden @max-[52rem]:inline">番目</span>
      </FormCell>
      <FormCell label="工程" span="wide">
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger
            ref={ref}
            aria-label={`${row}番目の工程`}
            aria-invalid={fieldState.invalid || undefined}
            className="w-full"
          >
            <SelectValue placeholder="選択してください" />
          </SelectTrigger>
          <SelectContent>
            {processes.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.name}
                {option.isOutsourced && "(外注)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CellError message={fieldState.error?.message} />
      </FormCell>
      <NumberCell {...cell} name="setupMinutes" head="段取り(分)" label={`${row}番目の段取り時間`} disabled={isOutsourced} />
      <NumberCell {...cell} name="runMinutes" head="加工(分)" label={`${row}番目の加工時間`} disabled={isOutsourced} />
      <NumberCell {...cell} name="outsourceUnitPrice" head="外注単価(円)" label={`${row}番目の外注単価`} disabled={!isOutsourced} />
      <NumberCell {...cell} name="outsourceDays" head="外注日数" label={`${row}番目の外注日数`} disabled={!isOutsourced} />
      <NumberCell {...cell} name="notes" head="作業の注意点" label={`${row}番目の注意点`} isText />
      <FormCell span="corner">
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === 0}
            aria-label={`${row}番目を上へ移動`}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={isLast}
            aria-label={`${row}番目を下へ移動`}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`${row}番目を削除`} onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </FormCell>
    </FormRow>
  );
}

type NumberCellProps = {
  control: Control<RoutingFormValues>;
  index: number;
  name: keyof RoutingFormValues["steps"][number];
  label: string;
  /** 表の見出しと同じ項目名 */
  head: string;
  disabled?: boolean;
  isText?: boolean;
};

function NumberCell({ control, index, name, label, head, disabled, isText }: NumberCellProps) {
  const { field, fieldState } = useController({ control, name: `steps.${index}.${name}` });
  return (
    <FormCell label={head} span={isText ? "wide" : "normal"}>
      <Input
        {...field}
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        // 無効にすると値が送られなくなるため、見た目と入力だけを止める
        readOnly={disabled}
        tabIndex={disabled ? -1 : undefined}
        value={disabled ? "" : field.value}
        placeholder={disabled ? "–" : undefined}
        inputMode={isText ? undefined : "decimal"}
        className={isText ? undefined : "text-right tabular-nums read-only:bg-muted"}
      />
      <CellError message={fieldState.error?.message} />
    </FormCell>
  );
}
