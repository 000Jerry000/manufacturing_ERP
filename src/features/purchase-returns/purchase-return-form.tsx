"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { Quantity } from "@/components/common/quantity";
import { TableHead } from "@/components/ui/table";
import { createPurchaseReturnAction } from "@/features/purchase-returns/actions";
import {
  type PurchaseReturnFormValues,
  RETURN_HANDLING_LABELS,
  purchaseReturnSchema,
} from "@/features/purchase-returns/schema";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

export type ReturnableLine = {
  id: string;
  code: string;
  name: string;
  specification: string;
  unit: string;
  accepted: string;
  returnable: string;
};

type PurchaseReturnFormProps = {
  defaultValues: PurchaseReturnFormValues;
  lines: ReturnableLine[];
  warehouses: { value: string; label: string }[];
};

export function PurchaseReturnForm({ defaultValues, lines, warehouses }: PurchaseReturnFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(purchaseReturnSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control, formState } = form;
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createPurchaseReturnAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`返品を登録しました(${result.data.number})`);
    router.push(`/goods-receipts/returns/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="返品を登録"
      cancelHref={`/goods-receipts/${defaultValues.goodsReceiptId}`}
      className="max-w-6xl"
    >
      <FormSection title="返品の内容">
        <TextField control={control} name="returnDate" label="返品日" required type="date" />
        <SelectField
          control={control}
          name="warehouseId"
          label="返品する品物のある倉庫"
          required
          options={warehouses}
        />
        <TextField control={control} name="reason" label="返品の理由" required />
        <SelectField
          control={control}
          name="handling"
          label="返品後の扱い"
          required
          options={optionsOf(RETURN_HANDLING_LABELS)}
          hint="代替品を受け取る場合は、返品した分が発注残に戻ります"
        />
      </FormSection>
      <section className="border-b">
        <FormTable>
          <FormHead>
            <TableHead className="min-w-56">材料</TableHead>
            <TableHead className="text-right">受入数</TableHead>
            <TableHead className="text-right">返品できる数</TableHead>
            <TableHead className="w-40 min-w-40">返品数</TableHead>
          </FormHead>
          <FormBody>
            {lines.map((line, index) => (
              <FormRow key={line.id}>
                <FormCell span="main" className="whitespace-normal">
                  <span className="mr-2 tabular-nums">{line.code}</span>
                  {line.name}
                  {line.specification && (
                    <span className="block text-xs text-muted-foreground">{line.specification}</span>
                  )}
                </FormCell>
                <FormCell label="受入数" className="pt-3.5 text-right">
                  <Quantity value={line.accepted} unit={line.unit} />
                </FormCell>
                <FormCell label="返品できる数" className="pt-3.5 text-right">
                  <Quantity value={line.returnable} unit={line.unit} />
                </FormCell>
                <FormCell label="返品数">
                  <CellInput
                    control={control}
                    name={`lines.${index}.quantity`}
                    label={`${line.name}の返品数`}
                    numeric
                  />
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
        <div className="border-t px-6 py-3 text-sm text-muted-foreground">
          返品しない明細は空欄にしてください。受入検査で不合格にした分は、既に在庫から除いているため含みません。
          {listError && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
      </section>
      <FormSection title="備考">
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
