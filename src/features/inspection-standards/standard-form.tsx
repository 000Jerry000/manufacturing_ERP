"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type FieldPath, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { Button } from "@/components/ui/button";
import { TableHead } from "@/components/ui/table";
import {
  type InspectedItemOption,
  createStandardAction,
  lookupInspectedItemsAction,
  reviseStandardAction,
} from "@/features/inspection-standards/actions";
import {
  EMPTY_STANDARD_ITEM,
  SAMPLING_LABELS,
  type StandardFormValues,
  standardSchema,
} from "@/features/inspection-standards/schema";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import type { InspectionType } from "@/generated/prisma/enums";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type ItemValues = StandardFormValues["items"][number];

const CELLS: { name: keyof ItemValues; label: string; width: string; numeric?: boolean }[] = [
  { name: "name", label: "検査項目", width: "min-w-40" },
  { name: "method", label: "測定の方法・器具", width: "min-w-36" },
  { name: "lowerLimit", label: "下限", width: "w-28 min-w-28", numeric: true },
  { name: "upperLimit", label: "上限", width: "w-28 min-w-28", numeric: true },
  { name: "unit", label: "単位", width: "w-20 min-w-20" },
  { name: "criteria", label: "合格の基準", width: "min-w-52" },
];

/** 材料は受入検査、製品は工程内検査と最終検査の基準を決める */
const typesOf = (item: InspectedItemOption | null) => {
  const types: InspectionType[] = item?.type === "MATERIAL" ? ["RECEIVING"] : ["IN_PROCESS", "FINAL"];
  return optionsOf(INSPECTION_TYPE_LABELS).filter((option) => !item || types.includes(option.value));
};

type StandardFormProps = {
  /** 改訂では、対象を変えられない */
  revising?: { id: string; version: number };
  defaultValues: StandardFormValues;
  item: InspectedItemOption | null;
  processes: { value: string; label: string }[];
  cancelHref: string;
};

export function StandardForm({ revising, defaultValues, item: initialItem, processes, cancelHref }: StandardFormProps) {
  const router = useRouter();
  const send = useSend();
  const [item, setItem] = useState(initialItem);
  const form = useForm({ resolver: zodResolver(standardSchema, undefined, { raw: true }), defaultValues });
  const { control, formState, setValue } = form;
  const items = useFieldArray({ control, name: "items" });
  const type = useWatch({ control, name: "type" });
  const sampling = useWatch({ control, name: "sampling" });
  const listError = formState.errors.items?.root?.message ?? formState.errors.items?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = revising
      ? await send(reviseStandardAction, { ...revising, values })
      : await send(createStandardAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(revising ? "検査基準を改訂しました" : "検査基準を登録しました");
    router.push(`/inspection-standards/${(result.data as { id: string }).id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel={revising ? "改訂する" : "登録する"}
      cancelHref={cancelHref}
      className="max-w-6xl"
    >
      <FormSection title="対象と方法" columns={3}>
        <LookupField
          control={control}
          name="itemId"
          label="品目"
          required
          initialOption={initialItem}
          readOnly={Boolean(revising)}
          load={(query) => lookupInspectedItemsAction({ query })}
          onSelect={(option) => {
            setItem(option);
            const types = typesOf(option);
            if (!types.some((row) => row.value === form.getValues("type"))) setValue("type", types[0]!.value);
          }}
        />
        {!revising && (
          <SelectField control={control} name="type" label="検査の種類" required options={typesOf(item)} />
        )}
        {!revising && type === "IN_PROCESS" && (
          <SelectField control={control} name="processId" label="工程" required options={processes} />
        )}
        {type !== "FINAL" && (
          <SelectField
            control={control}
            name="sampling"
            label="検査の方法"
            required
            options={optionsOf(SAMPLING_LABELS)}
          />
        )}
        {type !== "FINAL" && sampling === "SAMPLE" && (
          <TextField
            control={control}
            name="sampleSize"
            label="抜き取る数"
            required
            inputMode="decimal"
            suffix={item?.unit}
            hint="対象がこの数より少ないときは、全数を検査します"
          />
        )}
        <TextField
          control={control}
          name="allowedDefectRate"
          label="合格とする不良率"
          required
          inputMode="decimal"
          suffix="%以下"
          hint="検査数に対する不合格数の割合です。0なら、不合格が1つでもあれば不合格にします"
        />
      </FormSection>

      <section className="border-b">
        <div className="px-6 pt-6 pb-3">
          <h2 className="font-bold">検査項目と合格の基準</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            寸法などの測定値は、下限と上限で自動的に判定します。外観などは、合格の基準を文章で入力します。
          </p>
        </div>
        <FormTable>
          <FormHead>
            {CELLS.map((cell) => (
              <TableHead key={cell.name} className={cell.width}>
                {cell.label}
              </TableHead>
            ))}
            <TableHead className="w-12 min-w-12">
              <span className="sr-only">行の操作</span>
            </TableHead>
          </FormHead>
          <FormBody>
            {items.fields.map((field, index) => (
              <FormRow key={field.id}>
                {CELLS.map((cell) => (
                  <FormCell key={cell.name} label={cell.label} span={cell.numeric ? "normal" : "wide"}>
                    <CellInput
                      control={control}
                      name={`items.${index}.${cell.name}` as FieldPath<StandardFormValues>}
                      label={`${index + 1}行目の${cell.label}`}
                      numeric={cell.numeric}
                    />
                  </FormCell>
                ))}
                <FormCell span="corner">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${index + 1}行目を削除`}
                    onClick={() => items.remove(index)}
                  >
                    <Trash2 />
                  </Button>
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
        <div className="border-t p-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => items.append({ ...EMPTY_STANDARD_ITEM }, { shouldFocus: false })}
          >
            <Plus />
            検査項目を追加
          </Button>
          {listError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
      </section>

      <FormSection title={revising ? "改訂の内容" : "備考"}>
        <TextareaField
          control={control}
          name="notes"
          label={revising ? "改訂の内容" : "備考"}
          required={Boolean(revising)}
          hint={revising ? "変えた点と理由を入力します" : undefined}
          className="sm:col-span-2"
        />
      </FormSection>
    </EntityForm>
  );
}
