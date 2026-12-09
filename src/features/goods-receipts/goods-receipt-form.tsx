"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { Quantity } from "@/components/common/quantity";
import { TableHead } from "@/components/ui/table";
import { createGoodsReceiptAction } from "@/features/goods-receipts/actions";
import { type GoodsReceiptFormValues, goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

export type ReceivableLine = {
  id: string;
  name: string;
  specification: string;
  unit: string;
  ordered: string;
  remaining: string;
  dueDate: string;
  /** 倉庫の ID ごとの棚番。材料ではない明細は空 */
  locations: Record<string, string>;
};

type GoodsReceiptFormProps = {
  defaultValues: GoodsReceiptFormValues;
  lines: ReceivableLine[];
  warehouses: { value: string; label: string }[];
  isSubcontract: boolean;
};

export function GoodsReceiptForm({ defaultValues, lines, warehouses, isSubcontract }: GoodsReceiptFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(goodsReceiptSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control, formState } = form;
  const warehouseId = useWatch({ control, name: "warehouseId" });
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createGoodsReceiptAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`入荷を登録しました(${result.data.number})`);
    router.push(`/goods-receipts/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="入荷を登録"
      cancelHref={`/purchase-orders/${defaultValues.purchaseOrderId}`}
      className="max-w-6xl"
    >
      <FormSection title="入荷の内容" columns={3}>
        <TextField control={control} name="receiptDate" label="入荷日" required type="date" />
        <TextField control={control} name="deliveryNoteNumber" label="納品書番号" hint="仕入先の納品書に記載された番号" />
        <SelectField
          control={control}
          name="warehouseId"
          label={isSubcontract ? "受入場所" : "入庫先の倉庫"}
          required
          options={warehouses}
        />
      </FormSection>
      <section className="border-b">
        <FormTable>
          <FormHead>
            <TableHead className="min-w-56">品名</TableHead>
            {!isSubcontract && <TableHead>棚番</TableHead>}
            <TableHead>納期</TableHead>
            <TableHead className="text-right">発注数</TableHead>
            <TableHead className="text-right">発注残</TableHead>
            <TableHead className="w-32 min-w-32">納品数</TableHead>
            <TableHead className="w-32 min-w-32">うち返品</TableHead>
            <TableHead className="min-w-52">返品の理由</TableHead>
          </FormHead>
          <FormBody>
            {lines.map((line, index) => (
              <FormRow key={line.id}>
                <FormCell span="main" className="whitespace-normal">
                  {line.name}
                  {line.specification && (
                    <span className="block text-xs text-muted-foreground">{line.specification}</span>
                  )}
                </FormCell>
                {!isSubcontract && (
                  <FormCell label="棚番" className="pt-3.5">{line.locations[warehouseId] ?? "–"}</FormCell>
                )}
                <FormCell label="納期" className="pt-3.5">{line.dueDate}</FormCell>
                <FormCell label="発注数" className="pt-3.5 text-right">
                  <Quantity value={line.ordered} unit={line.unit} />
                </FormCell>
                <FormCell label="発注残" className="pt-3.5 text-right">
                  <Quantity value={line.remaining} unit={line.unit} />
                </FormCell>
                <FormCell label="納品数">
                  <CellInput
                    control={control}
                    name={`lines.${index}.deliveredQuantity`}
                    label={`${line.name}の納品数`}
                    numeric
                  />
                </FormCell>
                <FormCell label="うち返品">
                  <CellInput
                    control={control}
                    name={`lines.${index}.rejectedQuantity`}
                    label={`${line.name}の返品数`}
                    numeric
                  />
                </FormCell>
                <FormCell label="返品の理由" span="wide">
                  <CellInput
                    control={control}
                    name={`lines.${index}.rejectReason`}
                    label={`${line.name}の返品の理由`}
                  />
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
        <div className="border-t px-6 py-3 text-sm text-muted-foreground">
          届いていない明細は、納品数を空欄か0にしてください。返品した分は、発注残として残ります。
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
