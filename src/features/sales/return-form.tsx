"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createSalesReturnAction } from "@/features/sales/actions";
import { SCRAP, type SalesReturnFormValues, salesReturnSchema } from "@/features/sales/schema";
import { applyActionErrors } from "@/lib/form-errors";

export type ReturnableLine = {
  id: string;
  name: string;
  specification: string;
  unit: string;
  unitPrice: string;
  discountRate: string;
  sold: string;
  returnable: string;
};

type ReturnFormProps = {
  defaultValues: SalesReturnFormValues;
  lines: ReturnableLine[];
  warehouses: { value: string; label: string }[];
};

export function ReturnForm({ defaultValues, lines, warehouses }: ReturnFormProps) {
  const router = useRouter();
  const form = useForm({ resolver: zodResolver(salesReturnSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await createSalesReturnAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`返品を登録しました(${result.data.number})`);
    router.push(`/sales/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
      submitLabel="返品を登録"
      cancelHref={`/sales/${defaultValues.originalId}`}
      className="max-w-6xl"
    >
      <FormSection title="返品の内容">
        <TextField control={control} name="salesDate" label="返品日" required type="date" />
        <SelectField
          control={control}
          name="warehouseId"
          label="戻ってきた製品"
          required
          hint="在庫に戻すと、出荷したときの原価で入庫します"
          options={[
            ...warehouses.map((row) => ({ ...row, label: `${row.label}の在庫に戻す` })),
            { value: SCRAP, label: "在庫に戻さず廃棄する" },
          ]}
        />
      </FormSection>
      <section className="border-b">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-48">製品</TableHead>
              <TableHead className="text-right">単価</TableHead>
              <TableHead className="text-right">売上の数</TableHead>
              <TableHead className="text-right">返品できる数</TableHead>
              <TableHead className="w-36 min-w-36">返品数</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={line.id} className="hover:bg-transparent">
                <TableCell className="pt-3.5 align-top whitespace-normal">
                  {line.name}
                  {line.specification && (
                    <span className="block text-xs text-muted-foreground">{line.specification}</span>
                  )}
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top tabular-nums">
                  <UnitPrice line={line} />
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={line.sold} unit={line.unit} />
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={line.returnable} unit={line.unit} />
                </TableCell>
                <TableCell className="align-top">
                  <CellInput control={control} name={`lines.${index}.quantity`} label={`${line.name}の返品数`} numeric />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {listError && (
          <p role="alert" className="border-t px-6 py-3 text-xs text-destructive">
            {listError}
          </p>
        )}
      </section>
      <FormSection title="理由">
        <TextareaField control={control} name="reason" label="返品の理由" required className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
