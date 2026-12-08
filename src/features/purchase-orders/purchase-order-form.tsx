"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { LinesEditor } from "@/components/common/lines-editor";
import { lookupPurchaseItemsAction, lookupSuppliersAction } from "@/features/lookup/actions";
import type { LineItemOption, LookupOption } from "@/features/lookup/types";
import { createPurchaseOrderAction, updatePurchaseOrderAction } from "@/features/purchase-orders/actions";
import {
  PURCHASE_TAX_ROUNDING,
  type PurchaseOrderFormValues,
  purchaseOrderSchema,
} from "@/features/purchase-orders/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type PurchaseOrderFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  defaultValues: PurchaseOrderFormValues;
  supplier: LookupOption | null;
  items: LineItemOption[];
};

export function PurchaseOrderForm({ editing, defaultValues, supplier, items }: PurchaseOrderFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(purchaseOrderSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const supplierId = useWatch({ control, name: "supplierId" });
  const isSubcontract = defaultValues.type === "SUBCONTRACT";

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updatePurchaseOrderAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("発注を変更しました");
      router.push(`/purchase-orders/${editing.id}`);
      return;
    }
    const result = await send(createPurchaseOrderAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`発注を登録しました(${result.data.number})`);
    router.push(`/purchase-orders/${result.data.id}`);
  });

  return (
    <FormProvider {...form}>
      <EntityForm
        onSubmit={onSubmit}
        state={form.formState}
        submitLabel={editing ? "変更を保存" : "登録する"}
        cancelHref={editing ? `/purchase-orders/${editing.id}` : "/purchase-orders"}
        className="max-w-7xl"
      >
        <FormSection title="発注の内容" columns={3}>
          <LookupField
            control={control}
            name="supplierId"
            label={isSubcontract ? "外注先" : "仕入先"}
            required
            initialOption={supplier}
            load={(query) => lookupSuppliersAction({ query })}
          />
          <TextField control={control} name="orderDate" label="発注日" required type="date" />
          <TextField control={control} name="deliveryPlace" label="納入場所" />
        </FormSection>
        <LinesEditor
          itemLabel={isSubcontract ? "加工の内容" : "材料"}
          items={items}
          load={(query) => lookupPurchaseItemsAction({ query, supplierId })}
          allowFreeText
          fixedItems={isSubcontract}
          defaultDueDate=""
          taxRounding={PURCHASE_TAX_ROUNDING}
        />
        <FormSection
          title="備考"
          description={
            isSubcontract ? undefined : "工具や消耗品など、在庫として管理しないものは品名を直接入力してください。"
          }
        >
          <TextareaField control={control} name="notes" label="備考" hint="注文書に印刷されます" />
          <TextareaField control={control} name="internalNotes" label="社内メモ" hint="書類には印刷されません" />
        </FormSection>
      </EntityForm>
    </FormProvider>
  );
}
