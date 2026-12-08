"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { UNIT_OPTIONS } from "@/features/items/schema";
import { lookupSuppliersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createMaterialAction, updateMaterialAction } from "@/features/materials/actions";
import { type MaterialFormValues, createMaterialSchema } from "@/features/materials/schema";
import { CODE_HINT } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type MaterialFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number; supplier: LookupOption | null };
  categories: { value: string; label: string }[];
  defaultValues: MaterialFormValues;
  /** 発注点の目安。新規登録では、使った実績がないため省略する */
  reorderHint?: string;
};

export function MaterialForm({ editing, categories, defaultValues, reorderHint }: MaterialFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(createMaterialSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const unit = useWatch({ control, name: "unit" });

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateMaterialAction, { id: editing.id, version: editing.version, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("材料の登録内容を変更しました");
      router.push(`/materials/${editing.id}`);
      return;
    }
    const result = await send(createMaterialAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`材料を登録しました(${result.data.code})`);
    router.push(`/materials/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/materials/${editing.id}` : "/materials"}
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="材料コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <SelectField control={control} name="categoryId" label="区分" required options={categories} />
        <TextField control={control} name="name" label="品名" required className="sm:col-span-2" />
        <TextField control={control} name="grade" label="材質" placeholder="例: SUS304" />
        <TextField control={control} name="dimensions" label="形状・寸法" placeholder="例: 丸棒 φ20×4000" />
        <SelectField control={control} name="unit" label="単位" required options={UNIT_OPTIONS} />
      </FormSection>

      <FormSection title="調達・在庫">
        <LookupField
          control={control}
          name="defaultSupplierId"
          label="標準仕入先"
          initialOption={editing?.supplier}
          load={(query) => lookupSuppliersAction({ query })}
        />
        <TextField
          control={control}
          name="standardCost"
          label="標準仕入単価(税抜)"
          required
          inputMode="decimal"
          suffix={`円/${unit}`}
        />
        <TextField
          control={control}
          name="orderLot"
          label="発注単位"
          required
          inputMode="decimal"
          suffix={unit}
          hint="この倍数で発注します"
        />
        <TextField
          control={control}
          name="leadTimeDays"
          label="調達日数"
          required
          inputMode="numeric"
          suffix="日"
          hint="発注から入荷までの日数"
        />
        <TextField
          control={control}
          name="safetyStock"
          label="安全在庫"
          required
          inputMode="decimal"
          suffix={unit}
          hint="使う量の増加や入荷の遅れに備えて、残しておく数"
        />
        <TextField
          control={control}
          name="reorderPoint"
          label="発注点"
          required
          inputMode="decimal"
          suffix={unit}
          hint={reorderHint ?? "見込みの在庫がこの数を下回ると、手配を提案します"}
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
