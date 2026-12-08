"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { LinesEditor } from "@/components/common/lines-editor";
import { lookupPurchaseItemsAction, lookupSuppliersAction } from "@/features/lookup/actions";
import type { LineItemOption, LookupOption } from "@/features/lookup/types";
import { createPurchaseRequestAction, updatePurchaseRequestAction } from "@/features/purchase-requests/actions";
import { type PurchaseRequestFormValues, purchaseRequestSchema } from "@/features/purchase-requests/schema";
import { selectableOptions } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type PurchaseRequestFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  defaultValues: PurchaseRequestFormValues;
  departments: { id: string; name: string }[];
  items: LineItemOption[];
  suppliers: LookupOption[];
  showPrice: boolean;
};

export function PurchaseRequestForm({
  editing,
  defaultValues,
  departments,
  items,
  suppliers,
  showPrice,
}: PurchaseRequestFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(purchaseRequestSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updatePurchaseRequestAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("購買依頼を変更しました");
      router.push(`/purchase-requests/${editing.id}`);
      return;
    }
    const result = await send(createPurchaseRequestAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`購買依頼を登録しました(${result.data.number})`);
    router.push(`/purchase-requests/${result.data.id}`);
  });

  return (
    <FormProvider {...form}>
      <EntityForm
        onSubmit={onSubmit}
        state={form.formState}
        submitLabel={editing ? "変更を保存" : "登録する"}
        cancelHref={editing ? `/purchase-requests/${editing.id}` : "/purchase-requests"}
        className="max-w-7xl"
      >
        <FormSection title="依頼の内容" columns={3}>
          <TextField control={control} name="requestDate" label="依頼日" required type="date" />
          <SelectField
            control={control}
            name="departmentId"
            label="依頼部署"
            options={selectableOptions(departments)}
          />
          <TextField
            control={control}
            name="purpose"
            label="使い道・理由"
            required
            hint="承認する人に伝わるように入力してください"
          />
        </FormSection>
        <LinesEditor
          itemLabel="材料"
          items={items}
          load={(query) => lookupPurchaseItemsAction({ query, supplierId: "" })}
          allowFreeText
          defaultDueDate=""
          dueDateLabel="希望納期"
          showPrice={showPrice}
          suppliers={{ options: suppliers, load: (query) => lookupSuppliersAction({ query }) }}
        />
        <FormSection
          title="備考"
          description="工具や消耗品など、在庫として管理しないものは品名を直接入力してください。"
        >
          <TextareaField control={control} name="notes" label="備考" />
        </FormSection>
      </EntityForm>
    </FormProvider>
  );
}
