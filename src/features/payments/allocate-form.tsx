"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm } from "@/components/common/form-controls";
import { allocatePaymentAction } from "@/features/payments/actions";
import { AllocationTable } from "@/features/payments/allocation-table";
import type { OpenInvoice } from "@/features/payments/queries";
import { allocatePaymentSchema } from "@/features/payments/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { toDecimal } from "@/lib/money";
import { useSend } from "@/lib/use-send";

type AllocateFormProps = { id: string; version: number; unapplied: string; invoices: OpenInvoice[] };

/** 未消込で残っている金額を、あとから請求に充てる */
export function AllocateForm({ id, version, unapplied, invoices }: AllocateFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(allocatePaymentSchema, undefined, { raw: true }),
    defaultValues: { id, version, allocations: invoices.map((row) => ({ invoiceId: row.id, amount: "" })) },
  });
  const { control, formState } = form;
  const allocations = useWatch({ control, name: "allocations" });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(allocatePaymentAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("請求に消し込みました");
    router.push(`/payments/${id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="消込を登録"
      cancelHref={`/payments/${id}`}
      className="max-w-6xl"
    >
      <AllocationTable
        control={control}
        invoices={invoices}
        values={allocations}
        available={toDecimal(unapplied)}
        error={formState.errors.allocations?.root?.message ?? formState.errors.allocations?.message}
        onDistribute={(amounts) =>
          form.setValue(
            "allocations",
            invoices.map((row, index) => ({ invoiceId: row.id, amount: amounts[index]! })),
            { shouldDirty: true, shouldValidate: formState.isSubmitted },
          )
        }
      />
    </EntityForm>
  );
}
