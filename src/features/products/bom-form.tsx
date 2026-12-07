"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Control, useController, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, TextField } from "@/components/common/form-controls";
import { CellError } from "@/components/common/lines-editor";
import { LookupSelect } from "@/components/common/lookup-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { lookupComponentsAction } from "@/features/lookup/actions";
import type { ItemLookupOption } from "@/features/lookup/types";
import { updateBomAction } from "@/features/products/actions";
import { type BomFormValues, bomSchema } from "@/features/products/schema";
import { applyActionErrors } from "@/lib/form-errors";

type BomFormProps = {
  product: { id: string; version: number; unit: string };
  /** 最初の版では、過去の日付も選べる */
  isFirst: boolean;
  today: string;
  defaultValues: BomFormValues;
  /** 登録済みの部材。ID から表示名と単位を引くために渡す */
  components: ItemLookupOption[];
};

export function BomForm({ product, isFirst, today, defaultValues, components }: BomFormProps) {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(bomSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: "lines" });
  const effectiveFrom = useWatch({ control: form.control, name: "effectiveFrom" });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await updateBomAction({ id: product.id, version: product.version, values });
    if (!result.ok) return applyActionErrors(form, result);
    const { revision } = result.data;
    if (revision) toast.success(`部品構成の第${revision}版を登録しました`);
    else toast.info("内容が同じため、新しい版は作りませんでした");
    router.push(`/boms/${product.id}${revision ? `?version=${revision}` : ""}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={form.formState.isSubmitting}
      submitLabel="構成を保存"
      cancelHref={`/boms/${product.id}`}
      className="max-w-6xl"
    >
      <FormSection
        title="適用"
        description="適用開始日以降に始まる生産計画に使います。それより前に始まる計画には、いままでの版を使います。"
      >
        <TextField
          control={form.control}
          name="effectiveFrom"
          label="適用開始日"
          required
          type="date"
          hint={
            isFirst
              ? "この日より前に始める製造は、計画できません"
              : effectiveFrom > today
                ? "この日が来るまでは、いままでの版を使います"
                : "今日から切り替えます"
          }
        />
        <TextField control={form.control} name="notes" label="変更の理由" hint="設計変更の番号や、変えた理由" />
      </FormSection>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12 min-w-12 text-right">行</TableHead>
            <TableHead className="min-w-80">部材</TableHead>
            <TableHead className="w-44 min-w-44">数量(製品1{product.unit}あたり)</TableHead>
            <TableHead className="w-28 min-w-28">ロス率</TableHead>
            <TableHead className="min-w-40">備考</TableHead>
            <TableHead className="w-32 min-w-32">
              <span className="sr-only">行の操作</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                部材が登録されていません。「部材を追加」から登録してください。
              </TableCell>
            </TableRow>
          )}
          {fields.map((field, index) => (
            <BomLineFields
              key={field.id}
              control={form.control}
              index={index}
              productId={product.id}
              initialComponent={components.find((item) => item.id === field.componentItemId) ?? null}
              isLast={index === fields.length - 1}
              onMove={(to) => move(index, to)}
              onRemove={() => remove(index)}
            />
          ))}
        </TableBody>
      </Table>
      <div className="border-y p-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => append({ componentItemId: "", quantity: "1", lossRate: "0", notes: "" }, { shouldFocus: false })}
        >
          <Plus />
          部材を追加
        </Button>
      </div>
    </EntityForm>
  );
}

type BomLineFieldsProps = {
  control: Control<BomFormValues>;
  index: number;
  productId: string;
  initialComponent: ItemLookupOption | null;
  isLast: boolean;
  onMove: (to: number) => void;
  onRemove: () => void;
};

function BomLineFields({
  control,
  index,
  productId,
  initialComponent,
  isLast,
  onMove,
  onRemove,
}: BomLineFieldsProps) {
  const row = index + 1;
  const component = useController({ control, name: `lines.${index}.componentItemId` });
  const quantity = useController({ control, name: `lines.${index}.quantity` });
  const lossRate = useController({ control, name: `lines.${index}.lossRate` });
  const notes = useController({ control, name: `lines.${index}.notes` });
  const [selected, setSelected] = useState(initialComponent);

  return (
    <TableRow className="align-top hover:bg-transparent">
      <TableCell className="pt-4 text-right align-top tabular-nums">{row}</TableCell>
      <TableCell className="align-top">
        <LookupSelect
          aria-label={`${row}行目の部材`}
          aria-invalid={component.fieldState.invalid || undefined}
          value={selected}
          load={(query) => lookupComponentsAction({ query, excludeId: productId })}
          onChange={(option) => {
            setSelected(option);
            component.field.onChange(option?.id ?? "");
          }}
        />
        <CellError message={component.fieldState.error?.message} />
      </TableCell>
      <TableCell className="align-top">
        <div className="flex items-center gap-2">
          <Input
            aria-label={`${row}行目の数量`}
            aria-invalid={quantity.fieldState.invalid || undefined}
            inputMode="decimal"
            className="text-right tabular-nums"
            {...quantity.field}
          />
          <span className="w-8 shrink-0 text-muted-foreground">{selected?.unit}</span>
        </div>
        <CellError message={quantity.fieldState.error?.message} />
      </TableCell>
      <TableCell className="align-top">
        <div className="flex items-center gap-2">
          <Input
            aria-label={`${row}行目のロス率`}
            aria-invalid={lossRate.fieldState.invalid || undefined}
            inputMode="decimal"
            className="text-right tabular-nums"
            {...lossRate.field}
          />
          <span className="text-muted-foreground">%</span>
        </div>
        <CellError message={lossRate.fieldState.error?.message} />
      </TableCell>
      <TableCell className="align-top">
        <Input aria-label={`${row}行目の備考`} {...notes.field} />
        <CellError message={notes.fieldState.error?.message} />
      </TableCell>
      <TableCell className="align-top">
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === 0}
            aria-label={`${row}行目を上へ移動`}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={isLast}
            aria-label={`${row}行目を下へ移動`}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`${row}行目を削除`} onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
