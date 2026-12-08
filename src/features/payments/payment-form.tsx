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
import { lookupPayersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createPaymentAction } from "@/features/payments/actions";
import { AllocationTable } from "@/features/payments/allocation-table";
import type { OpenInvoice } from "@/features/payments/queries";
import { PAYMENT_METHOD_LABELS, type PaymentFormValues, enteredYen, paymentSchema } from "@/features/payments/schema";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type PaymentFormProps = {
  defaultValues: PaymentFormValues;
  customer: LookupOption | null;
  invoices: OpenInvoice[];
  cancelHref: string;
};

export function PaymentForm({ defaultValues, customer, invoices, cancelHref }: PaymentFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(paymentSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const [method, amount, feeAmount, allocations] = useWatch({
    control,
    name: ["method", "amount", "feeAmount", "allocations"],
  });
  const isTransfer = method === "TRANSFER";

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createPaymentAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`入金を登録しました(${result.data.number})`);
    router.push(`/payments/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="入金を登録"
      cancelHref={cancelHref}
      className="max-w-6xl"
    >
      <FormSection title="入金の内容" columns={3}>
        <LookupField
          control={control}
          name="customerId"
          label="得意先"
          required
          initialOption={customer}
          load={(query) => lookupPayersAction({ query })}
          // 未入金の請求を読み込み直す
          onSelect={(option) => option && router.replace(`/payments/new?customer=${option.id}`)}
        />
        <TextField control={control} name="receivedOn" label="入金日" required type="date" />
        <SelectField
          control={control}
          name="method"
          label="入金方法"
          required
          options={optionsOf(PAYMENT_METHOD_LABELS)}
        />
        <TextField control={control} name="amount" label="入金額" required inputMode="decimal" suffix="円" />
        <TextField
          control={control}
          name="feeAmount"
          label="振込手数料"
          inputMode="decimal"
          suffix="円"
          disabled={!isTransfer && !feeAmount}
          hint="差し引かれて入金された場合だけ入力します"
        />
        <TextField control={control} name="payerName" label="振込名義" />
      </FormSection>
      {defaultValues.customerId && (
        <AllocationTable
          control={control}
          invoices={invoices}
          values={allocations}
          available={enteredYen(amount).add(enteredYen(feeAmount))}
          error={formState.errors.allocations?.root?.message ?? formState.errors.allocations?.message}
          onDistribute={(amounts) =>
            form.setValue(
              "allocations",
              invoices.map((row, index) => ({ invoiceId: row.id, amount: amounts[index]! })),
              { shouldDirty: true, shouldValidate: formState.isSubmitted },
            )
          }
        />
      )}
      <FormSection title="備考">
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
