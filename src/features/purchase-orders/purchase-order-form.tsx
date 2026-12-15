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
import { lookupProductionOrdersAction, lookupPurchaseItemsAction, lookupSuppliersAction } from "@/features/lookup/actions";
import type { LineItemOption, LookupOption } from "@/features/lookup/types";
import { createPurchaseOrderAction, updatePurchaseOrderAction } from "@/features/purchase-orders/actions";
import {
  PURCHASE_ORDER_DOCUMENTS,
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
  /** 対象の指示書。外注加工では、明細の工程から決まる */
  productionOrder?: LookupOption | null;
  items: LineItemOption[];
};

export function PurchaseOrderForm({ editing, defaultValues, supplier, productionOrder, items }: PurchaseOrderFormProps) {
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
          {!isSubcontract && (
            <LookupField
              control={control}
              name="productionOrderId"
              label="対象の指示書"
              hint="この製造のために買うものは、指示書を選ぶと材料費に集計します"
              initialOption={productionOrder}
              load={(query) => lookupProductionOrdersAction({ query })}
            />
          )}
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
        {isSubcontract && (
          <FormSection title="加工の依頼" description="加工依頼書に印刷されます。">
            <TextareaField
              control={control}
              name="suppliedItems"
              label="支給品"
              hint="外注先に渡す材料、図面、治具など(例: 図面1部、加工前の部品10個)"
            />
            <TextareaField
              control={control}
              name="workInstructions"
              label="加工の指示"
              hint="加工のしかた、仕上げ、検査の条件など(例: ねじ部はマスキングすること)"
            />
          </FormSection>
        )}
        <FormSection
          title="備考"
          description={
            isSubcontract ? undefined : "工具や消耗品など、在庫として管理しないものは品名を直接入力してください。"
          }
        >
          <TextareaField control={control} name="notes" label="備考" hint={`${PURCHASE_ORDER_DOCUMENTS[defaultValues.type]}に印刷されます`} />
          <TextareaField control={control} name="internalNotes" label="社内メモ" hint="書類には印刷されません" />
        </FormSection>
      </EntityForm>
    </FormProvider>
  );
}
