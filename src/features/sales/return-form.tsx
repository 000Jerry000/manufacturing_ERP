"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { TableHead } from "@/components/ui/table";
import { createSalesReturnAction } from "@/features/sales/actions";
import { SCRAP, type SalesReturnFormValues, salesReturnSchema } from "@/features/sales/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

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
  const send = useSend();
  const form = useForm({ resolver: zodResolver(salesReturnSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createSalesReturnAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`返品を登録しました(${result.data.number})`);
    router.push(`/sales/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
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
        <SelectField
          control={control}
          name="reship"
          label="代わりの品"
          required
          hint="出荷する場合は、返品した数を受注残に戻し、受注から出荷できるようにします"
          options={[
            { value: "NO", label: "出荷しない(返金・値引で精算する)" },
            { value: "YES", label: "代わりの品を出荷する" },
          ]}
        />
      </FormSection>
      <section className="border-b">
        <FormTable>
          <FormHead>
            <TableHead className="min-w-48">製品</TableHead>
            <TableHead className="text-right">単価</TableHead>
            <TableHead className="text-right">売上の数</TableHead>
            <TableHead className="text-right">返品できる数</TableHead>
            <TableHead className="w-36 min-w-36">返品数</TableHead>
          </FormHead>
          <FormBody>
            {lines.map((line, index) => (
              <FormRow key={line.id}>
                <FormCell span="main" className="pt-3.5 whitespace-normal">
                  {line.name}
                  {line.specification && (
                    <span className="block text-xs text-muted-foreground">{line.specification}</span>
                  )}
                </FormCell>
                <FormCell label="単価" className="pt-3.5 text-right tabular-nums">
                  <UnitPrice line={line} />
                </FormCell>
                <FormCell label="売上の数" className="pt-3.5 text-right">
                  <Quantity value={line.sold} unit={line.unit} />
                </FormCell>
                <FormCell label="返品できる数" className="pt-3.5 text-right">
                  <Quantity value={line.returnable} unit={line.unit} />
                </FormCell>
                <FormCell label="返品数">
                  <CellInput control={control} name={`lines.${index}.quantity`} label={`${line.name}の返品数`} numeric />
                </FormCell>
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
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
