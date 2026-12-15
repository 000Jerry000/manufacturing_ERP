"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { LinesEditor } from "@/components/common/lines-editor";
import {
  lookupEmployeesAction,
  lookupSalesCustomersAction,
  lookupSalesProductsAction,
} from "@/features/lookup/actions";
import type { LineItemOption, LookupOption, SalesCustomerOption } from "@/features/lookup/types";
import { createSalesOrderAction, updateSalesOrderAction } from "@/features/sales-orders/actions";
import { type SalesOrderFormValues, salesOrderSchema } from "@/features/sales-orders/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type SalesOrderFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  /** 見積から登録する場合の、見積番号 */
  quotationNumber?: string;
  defaultValues: SalesOrderFormValues;
  customer: SalesCustomerOption | null;
  salesRep: LookupOption | null;
  items: LineItemOption[];
};

export function SalesOrderForm({
  editing,
  quotationNumber,
  defaultValues,
  items,
  ...initial
}: SalesOrderFormProps) {
  const router = useRouter();
  const send = useSend();
  const [customer, setCustomer] = useState(initial.customer);
  const [salesRep, setSalesRep] = useState(initial.salesRep);
  const form = useForm({
    resolver: zodResolver(salesOrderSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control, setValue } = form;

  const onSelectCustomer = (option: SalesCustomerOption | null) => {
    setCustomer(option);
    if (!option) return;
    setValue("deliveryPlace", option.address);
    if (option.salesRep) {
      setSalesRep(option.salesRep);
      setValue("salesRepId", option.salesRep.id);
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateSalesOrderAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("受注を変更しました");
      router.push(`/sales-orders/${editing.id}`);
      return;
    }
    const result = await send(createSalesOrderAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`受注を登録しました(${result.data.number})`);
    router.push(`/sales-orders/${result.data.id}`);
  });

  return (
    <FormProvider {...form}>
      <EntityForm
        onSubmit={onSubmit}
        state={form.formState}
        submitLabel={editing ? "変更を保存" : "登録する"}
        cancelHref={editing ? `/sales-orders/${editing.id}` : "/sales-orders"}
        className="max-w-7xl"
      >
        <FormSection title="受注の内容" columns={3}>
          <LookupField
            control={control}
            name="customerId"
            label="得意先"
            required
            initialOption={initial.customer}
            load={(query) => lookupSalesCustomersAction({ query })}
            onSelect={onSelectCustomer}
            readOnly={!!quotationNumber}
            hint={quotationNumber && `見積「${quotationNumber}」から登録`}
          />
          <TextField control={control} name="subject" label="件名" required className="sm:col-span-2" />
          <TextField control={control} name="orderDate" label="受注日" required type="date" />
          <TextField
            control={control}
            name="customerOrderNumber"
            label="得意先注文番号"
            hint="注文書に記載された番号"
          />
          <LookupField
            key={salesRep?.id ?? ""}
            control={control}
            name="salesRepId"
            label="営業担当"
            initialOption={salesRep}
            load={(query) => lookupEmployeesAction({ query })}
          />
          <TextField
            control={control}
            name="deliveryPlace"
            label="納入先"
            className="sm:col-span-2 lg:col-span-3"
          />
        </FormSection>
        <LinesEditor
          itemLabel="製品"
          items={items}
          load={(query) => lookupSalesProductsAction({ query, customerId: customer?.id ?? "" })}
          defaultDueDate=""
          withDiscount
          isNewItem={(line) => Boolean(line.quotationLineId && line.name && !line.itemId)}
          taxRounding={customer?.taxRounding ?? "FLOOR"}
        />
        <FormSection title="備考" description="分けて納める場合は、納期ごとに明細の行を分けてください。">
          <TextareaField control={control} name="notes" label="備考" hint="注文請書に印刷されます" />
          <TextareaField control={control} name="internalNotes" label="社内メモ" hint="書類には印刷されません" />
        </FormSection>
      </EntityForm>
    </FormProvider>
  );
}
