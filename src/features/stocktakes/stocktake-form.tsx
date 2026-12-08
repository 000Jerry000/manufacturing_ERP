"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { createStocktakeAction } from "@/features/stocktakes/actions";
import { type StocktakeFormValues, stocktakeSchema } from "@/features/stocktakes/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type StocktakeFormProps = { defaultValues: StocktakeFormValues; warehouses: { value: string; label: string }[] };

export function StocktakeForm({ defaultValues, warehouses }: StocktakeFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(stocktakeSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createStocktakeAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`棚卸を始めました(${result.data.number})`);
    router.push(`/stocktakes/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="棚卸を始める"
      cancelHref="/stocktakes"
    >
      <FormSection title="棚卸の内容" description="選んだ倉庫に在庫がある品目の一覧を作ります。">
        <SelectField control={control} name="warehouseId" label="倉庫" required options={warehouses} />
        <TextField
          control={control}
          name="countDate"
          label="棚卸日"
          required
          type="date"
          hint="差異は、この日付の入出庫として記録します"
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
