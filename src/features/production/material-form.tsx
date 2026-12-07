"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useController, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, TextField } from "@/components/common/form-controls";
import { CellError } from "@/components/common/lines-editor";
import { Quantity } from "@/components/common/quantity";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { moveMaterialsAction } from "@/features/production/actions";
import { type MaterialMovementFormValues, materialMovementSchema } from "@/features/production/material-schema";
import { applyActionErrors } from "@/lib/form-errors";

export type MovableMaterial = {
  id: string;
  code: string;
  name: string;
  unit: string;
  required: string;
  issued: string;
  /** 選べる倉庫。在庫数を添えて表示する */
  warehouses: { value: string; label: string }[];
};

type MaterialFormProps = {
  defaultValues: MaterialMovementFormValues;
  materials: MovableMaterial[];
};

/** 出庫と戻しは、画面を分けて同じ入力欄を使う */
export function MaterialForm({ defaultValues, materials }: MaterialFormProps) {
  const router = useRouter();
  const form = useForm({ resolver: zodResolver(materialMovementSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const direction = useWatch({ control, name: "direction" });
  const isIssue = direction === "ISSUE";
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;
  const back = `/production-orders/${defaultValues.productionOrderId}`;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await moveMaterialsAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(isIssue ? "部材を出庫しました" : "部材を倉庫に戻しました");
    router.push(back);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
      submitLabel={isIssue ? "出庫を登録" : "戻しを登録"}
      cancelHref={back}
      className="max-w-6xl"
    >
      <FormSection title={isIssue ? "部材の出庫" : "余った部材の戻し"}>
        <TextField control={control} name="movedOn" label="日付" required type="date" />
      </FormSection>
      <section className="border-b">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-36 sm:min-w-56">部材</TableHead>
              <TableHead className="text-right">必要数</TableHead>
              <TableHead className="text-right">出庫済</TableHead>
              <TableHead className="min-w-52">{isIssue ? "出庫元の倉庫" : "戻し先の倉庫"}</TableHead>
              <TableHead className="w-44 min-w-44">{isIssue ? "出庫する数" : "戻す数"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {materials.map((material, index) => (
              <TableRow key={material.id} className="hover:bg-transparent">
                <TableCell className="pt-3.5 align-top whitespace-normal">
                  <span className="mr-2 tabular-nums">{material.code}</span>
                  {material.name}
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={material.required} unit={material.unit} />
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={material.issued} unit={material.unit} />
                </TableCell>
                <MaterialCells form={form} index={index} material={material} isIssue={isIssue} />
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="border-t px-6 py-3 text-sm text-muted-foreground">
          {isIssue
            ? "予定より多く使うときは、必要数を超えて出庫できます。今回使わない部材は、数を空欄にしてください。"
            : "使わずに残った分を戻すと、この製造指示の材料費から除きます。"}
          {listError && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
      </section>
    </EntityForm>
  );
}

function MaterialCells({
  form,
  index,
  material,
  isIssue,
}: {
  form: ReturnType<typeof useForm<MaterialMovementFormValues, unknown, MaterialMovementFormValues>>;
  index: number;
  material: MovableMaterial;
  isIssue: boolean;
}) {
  const { control } = form;
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name: `lines.${index}.warehouseId` });
  const quantity = useController({ control, name: `lines.${index}.quantity` });
  return (
    <>
      <TableCell className="align-top">
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger ref={ref} aria-label={`${material.name}の倉庫`} className="w-full">
            <SelectValue placeholder="選択してください" />
          </SelectTrigger>
          <SelectContent>
            {material.warehouses.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CellError message={fieldState.error?.message} />
      </TableCell>
      <TableCell className="align-top">
        <span className="flex items-center gap-1.5">
          <Input
            aria-label={`${material.name}の${isIssue ? "出庫数" : "戻す数"}`}
            aria-invalid={quantity.fieldState.invalid || undefined}
            inputMode="decimal"
            className="text-right tabular-nums"
            {...quantity.field}
          />
          <span className="w-6 shrink-0 text-xs text-muted-foreground">{material.unit}</span>
        </span>
        <CellError message={quantity.fieldState.error?.message} />
      </TableCell>
    </>
  );
}
