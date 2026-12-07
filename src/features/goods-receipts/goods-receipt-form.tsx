"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { type Control, useController, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { CellError } from "@/components/common/lines-editor";
import { Quantity } from "@/components/common/quantity";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createGoodsReceiptAction } from "@/features/goods-receipts/actions";
import { type GoodsReceiptFormValues, goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { applyActionErrors } from "@/lib/form-errors";

export type ReceivableLine = {
  id: string;
  name: string;
  specification: string;
  unit: string;
  ordered: string;
  remaining: string;
  dueDate: string;
};

type GoodsReceiptFormProps = {
  defaultValues: GoodsReceiptFormValues;
  lines: ReceivableLine[];
  warehouses: { value: string; label: string }[];
  isSubcontract: boolean;
};

export function GoodsReceiptForm({ defaultValues, lines, warehouses, isSubcontract }: GoodsReceiptFormProps) {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(goodsReceiptSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control, formState } = form;
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await createGoodsReceiptAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`入荷を登録しました(${result.data.number})`);
    router.push(`/goods-receipts/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">品名</TableHead>
              <TableHead>納期</TableHead>
              <TableHead className="text-right">発注数</TableHead>
              <TableHead className="text-right">発注残</TableHead>
              <TableHead className="w-32 min-w-32">納品数</TableHead>
              <TableHead className="w-32 min-w-32">うち返品</TableHead>
              <TableHead className="min-w-52">返品の理由</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={line.id} className="hover:bg-transparent">
                <TableCell className="align-top whitespace-normal">
                  {line.name}
                  {line.specification && (
                    <span className="block text-xs text-muted-foreground">{line.specification}</span>
                  )}
                </TableCell>
                <TableCell className="pt-3.5 align-top">{line.dueDate}</TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={line.ordered} unit={line.unit} />
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={line.remaining} unit={line.unit} />
                </TableCell>
                <TableCell className="align-top">
                  <CellInput
                    control={control}
                    name={`lines.${index}.deliveredQuantity`}
                    label={`${line.name}の納品数`}
                    numeric
                  />
                </TableCell>
                <TableCell className="align-top">
                  <CellInput
                    control={control}
                    name={`lines.${index}.rejectedQuantity`}
                    label={`${line.name}の返品数`}
                    numeric
                  />
                </TableCell>
                <TableCell className="align-top">
                  <CellInput
                    control={control}
                    name={`lines.${index}.rejectReason`}
                    label={`${line.name}の返品の理由`}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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

function CellInput({
  control,
  name,
  label,
  numeric = false,
}: {
  control: Control<GoodsReceiptFormValues>;
  name: `lines.${number}.${"deliveredQuantity" | "rejectedQuantity" | "rejectReason"}`;
  label: string;
  numeric?: boolean;
}) {
  const { field, fieldState } = useController({ control, name });
  return (
    <>
      <Input
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        inputMode={numeric ? "decimal" : undefined}
        className={numeric ? "text-right tabular-nums" : undefined}
        {...field}
      />
      <CellError message={fieldState.error?.message} />
    </>
  );
}
