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
import { lookupCustomersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createProductAction, updateProductAction } from "@/features/products/actions";
import {
  PRODUCT_CATEGORY_LABELS,
  type ProductFormValues,
  createProductSchema,
} from "@/features/products/schema";
import { CODE_HINT, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";

type ProductFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  customer?: LookupOption | null;
  defaultValues: ProductFormValues;
};

export function ProductForm({ editing, customer, defaultValues }: ProductFormProps) {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(createProductSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const unit = useWatch({ control, name: "unit" });

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await updateProductAction({ id: editing.id, version: editing.version, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("製品の登録内容を変更しました");
      router.push(`/products/${editing.id}`);
      return;
    }
    const result = await createProductAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`製品を登録しました(${result.data.code})`);
    router.push(`/products/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={form.formState.isSubmitting}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/products/${editing.id}` : "/products"}
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="製品コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <SelectField
          control={control}
          name="category"
          label="区分"
          required
          options={optionsOf(PRODUCT_CATEGORY_LABELS)}
        />
        <TextField control={control} name="name" label="品名" required className="sm:col-span-2" />
        <TextField control={control} name="drawingNumber" label="図番" />
        <TextField control={control} name="revision" label="改訂" placeholder="例: B" />
        <LookupField
          control={control}
          name="customerId"
          label="得意先"
          hint="特定の得意先向けの製品で選択します"
          initialOption={customer}
          load={(query) => lookupCustomersAction({ query })}
        />
        <SelectField control={control} name="unit" label="単位" required options={UNIT_OPTIONS} />
      </FormSection>

      <FormSection title="価格・製造">
        <TextField
          control={control}
          name="standardPrice"
          label="標準販売単価(税抜)"
          required
          inputMode="decimal"
          suffix={`円/${unit}`}
          hint="見積と受注の初期値になります"
        />
        <TextField
          control={control}
          name="standardCost"
          label="標準原価"
          required
          inputMode="decimal"
          suffix={`円/${unit}`}
          hint="部材費と加工費の合計"
        />
        <TextField
          control={control}
          name="leadTimeDays"
          label="製造日数"
          required
          inputMode="numeric"
          suffix="日"
        />
        <TextField
          control={control}
          name="safetyStock"
          label="安全在庫"
          required
          inputMode="decimal"
          suffix={unit}
          hint="受注生産品は0にします"
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
