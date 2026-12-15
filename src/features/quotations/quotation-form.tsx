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
import type { ProcessOption } from "@/features/process-steps/schema";
import { createQuotationAction, updateQuotationAction } from "@/features/quotations/actions";
import { LineCalculation } from "@/features/quotations/line-calculation";
import { type QuotationFormValues, quotationSchema } from "@/features/quotations/schema";
import { EMPTY_LINE, emptyCalculatedLine } from "@/lib/document-lines";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type QuotationFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  defaultValues: QuotationFormValues;
  customer: SalesCustomerOption | null;
  salesRep: LookupOption | null;
  items: LineItemOption[];
  /** 工程ごとの見積計算に使う、工程の選択肢と、登録済みの工程の外注先 */
  processes: ProcessOption[];
  suppliers?: LookupOption[];
  /** 管理費と利益の割合(%)の初期値 */
  profitRate: number;
  /** 工程ごとに計算することを前提に、計算の欄をはじめから開く */
  isProcessBased: boolean;
};

export function QuotationForm({
  editing,
  defaultValues,
  items,
  processes,
  suppliers = [],
  profitRate,
  isProcessBased,
  ...initial
}: QuotationFormProps) {
  const router = useRouter();
  const send = useSend();
  const [customer, setCustomer] = useState(initial.customer);
  const [salesRep, setSalesRep] = useState(initial.salesRep);
  const form = useForm({
    resolver: zodResolver(quotationSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control, setValue } = form;

  const onSelectCustomer = (option: SalesCustomerOption | null) => {
    setCustomer(option);
    if (!option) return;
    setValue("paymentTerms", option.paymentTerms);
    setValue("deliveryPlace", option.address);
    if (option.salesRep) {
      setSalesRep(option.salesRep);
      setValue("salesRepId", option.salesRep.id);
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateQuotationAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("見積を変更しました");
      router.push(`/quotations/${editing.id}`);
      return;
    }
    const result = await send(createQuotationAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`見積を登録しました(${result.data.number})`);
    router.push(`/quotations/${result.data.id}`);
  });

  return (
    <FormProvider {...form}>
      <EntityForm
        onSubmit={onSubmit}
        state={form.formState}
        submitLabel={editing ? "変更を保存" : "登録する"}
        cancelHref={editing ? `/quotations/${editing.id}` : "/quotations"}
        className="max-w-7xl"
      >
        <FormSection title="見積の内容" columns={3}>
          <LookupField
            control={control}
            name="customerId"
            label="得意先"
            required
            initialOption={initial.customer}
            load={(query) => lookupSalesCustomersAction({ query })}
            onSelect={onSelectCustomer}
          />
          <TextField control={control} name="subject" label="件名" required className="sm:col-span-2" />
          <TextField control={control} name="issueDate" label="見積日" required type="date" />
          <TextField control={control} name="validUntil" label="有効期限" required type="date" />
          <LookupField
            // 得意先を選んで担当者が変わったときに、表示も入れ替える
            key={salesRep?.id ?? ""}
            control={control}
            name="salesRepId"
            label="営業担当"
            initialOption={salesRep}
            load={(query) => lookupEmployeesAction({ query })}
          />
          <TextField
            control={control}
            name="deliveryTerms"
            label="納期"
            placeholder="例: ご注文後 3週間"
          />
          <TextField control={control} name="paymentTerms" label="支払条件" />
          <TextField control={control} name="deliveryPlace" label="受渡場所" />
        </FormSection>
        <LinesEditor
          itemLabel="製品"
          items={items}
          load={(query) => lookupSalesProductsAction({ query, customerId: customer?.id ?? "" })}
          allowFreeText
          withDiscount
          taxRounding={customer?.taxRounding ?? "FLOOR"}
          emptyLine={isProcessBased ? emptyCalculatedLine(profitRate) : EMPTY_LINE}
          detail={(index) => (
            <LineCalculation
              index={index}
              processes={processes}
              suppliers={suppliers}
              profitRate={profitRate}
              isPrimary={isProcessBased}
            />
          )}
        />
        <FormSection title="備考と引合">
          <TextareaField control={control} name="notes" label="備考" hint="見積書に印刷されます" />
          <TextareaField control={control} name="internalNotes" label="社内メモ" hint="見積書には印刷されません" />
          <TextField control={control} name="inquiryDate" label="引合日" type="date" />
          <TextareaField control={control} name="inquiryNotes" label="引合内容" hint="問い合わせの内容や要望など" />
        </FormSection>
      </EntityForm>
    </FormProvider>
  );
}
