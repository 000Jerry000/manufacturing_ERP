"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type Control, type FieldPath, useController, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { CellError } from "@/components/common/lines-editor";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createInspectionAction, updateInspectionAction } from "@/features/inspections/actions";
import { type InspectionFormValues, inspectionSchema, judgeMeasurement } from "@/features/inspections/schema";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { formatDecimal } from "@/lib/format";

export const EMPTY_MEASUREMENT: InspectionFormValues["measurements"][number] = {
  name: "",
  lowerLimit: "",
  upperLimit: "",
  unit: "mm",
  measuredValue: "",
  judgement: "PASS",
  notes: "",
};

type InspectionFormProps = {
  editing?: { id: string; version: number };
  defaultValues: InspectionFormValues;
  inspector: LookupOption | null;
  unit: string;
  /** 検査できる上限。最終検査では、この全数を検査する */
  available: string;
  warehouses: { value: string; label: string }[];
  cancelHref: string;
};

type FormControl = Control<InspectionFormValues>;

export function InspectionForm({
  editing,
  defaultValues,
  inspector,
  unit,
  available,
  warehouses,
  cancelHref,
}: InspectionFormProps) {
  const router = useRouter();
  const form = useForm({ resolver: zodResolver(inspectionSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const measurements = useFieldArray({ control, name: "measurements" });
  const defects = useFieldArray({ control, name: "defects" });
  const { type } = defaultValues;
  const listError = formState.errors.measurements?.root?.message ?? formState.errors.measurements?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = editing
      ? await updateInspectionAction({ ...editing, values })
      : await createInspectionAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(editing ? "検査を保存しました" : "検査を登録しました。内容を確認して承認を申請してください。");
    const id = editing?.id ?? (result.data as { id: string }).id;
    router.push(`/inspections/${id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
      submitLabel={editing ? "保存する" : "登録する"}
      cancelHref={cancelHref}
      className="max-w-6xl"
    >
      <FormSection title="検査の内容" columns={3}>
        <TextField control={control} name="inspectionDate" label="検査日" required type="date" />
        <LookupField
          control={control}
          name="inspectorId"
          label="検査した人"
          required
          initialOption={inspector}
          load={(query) => lookupEmployeesAction({ query })}
        />
        {type !== "IN_PROCESS" && (
          <SelectField
            control={control}
            name="warehouseId"
            label={type === "FINAL" ? "完成品の入庫先" : "材料のある倉庫"}
            required
            hint={type === "FINAL" ? "承認すると、合格した分を入庫します" : "承認すると、不合格の分を在庫から除きます"}
            options={warehouses}
          />
        )}
        <TextField
          control={control}
          name="quantity"
          label="検査数"
          required
          inputMode="decimal"
          suffix={unit}
          disabled={type === "FINAL"}
          hint={
            type === "FINAL"
              ? "最後の工程の良品の全数が対象です"
              : `${formatDecimal(available)}${unit}のうち、検査した数`
          }
        />
      </FormSection>

      <section className="border-b">
        <div className="px-6 pt-6 pb-3">
          <h2 className="font-bold">測定の結果</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            規格と測定値を入力すると、自動で判定します。外観など数値で測らない項目は、規格を空欄にして判定を選びます。
          </p>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-44">検査項目</TableHead>
              <TableHead className="w-28 min-w-28">下限</TableHead>
              <TableHead className="w-28 min-w-28">上限</TableHead>
              <TableHead className="w-20 min-w-20">単位</TableHead>
              <TableHead className="w-28 min-w-28">測定値</TableHead>
              <TableHead className="w-32 min-w-32">判定</TableHead>
              <TableHead className="min-w-36">備考</TableHead>
              <TableHead className="w-12 min-w-12">
                <span className="sr-only">行の操作</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {measurements.fields.map((field, index) => (
              <TableRow key={field.id} className="hover:bg-transparent">
                <Cell control={control} name={`measurements.${index}.name`} label={`${index + 1}行目の検査項目`} />
                <Cell control={control} name={`measurements.${index}.lowerLimit`} label={`${index + 1}行目の下限`} numeric />
                <Cell control={control} name={`measurements.${index}.upperLimit`} label={`${index + 1}行目の上限`} numeric />
                <Cell control={control} name={`measurements.${index}.unit`} label={`${index + 1}行目の単位`} />
                <Cell
                  control={control}
                  name={`measurements.${index}.measuredValue`}
                  label={`${index + 1}行目の測定値`}
                  numeric
                />
                <JudgementCell control={control} index={index} />
                <Cell control={control} name={`measurements.${index}.notes`} label={`${index + 1}行目の備考`} />
                <TableCell className="align-top">
                  <RemoveButton label={`検査項目の${index + 1}行目を削除`} onClick={() => measurements.remove(index)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="border-t p-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => measurements.append({ ...EMPTY_MEASUREMENT }, { shouldFocus: false })}
          >
            <Plus />
            検査項目を追加
          </Button>
          {listError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
      </section>

      <section className="border-b">
        <div className="px-6 pt-6 pb-3">
          <h2 className="font-bold">不合格の内訳</h2>
          <p className="mt-1 text-sm text-muted-foreground">すべて合格の場合は、入力しません。</p>
        </div>
        {defects.fields.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-44 min-w-44">不良の種類</TableHead>
                <TableHead className="w-36 min-w-36">数量({unit})</TableHead>
                <TableHead className="min-w-60">内容</TableHead>
                <TableHead className="w-12 min-w-12">
                  <span className="sr-only">行の操作</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {defects.fields.map((field, index) => (
                <TableRow key={field.id} className="hover:bg-transparent">
                  <TableCell className="align-top">
                    <CellSelect
                      control={control}
                      name={`defects.${index}.type`}
                      label={`${index + 1}行目の不良の種類`}
                      options={optionsOf(DEFECT_TYPE_LABELS)}
                    />
                  </TableCell>
                  <Cell control={control} name={`defects.${index}.quantity`} label={`${index + 1}行目の不合格数`} numeric />
                  <Cell control={control} name={`defects.${index}.notes`} label={`${index + 1}行目の不良の内容`} />
                  <TableCell className="align-top">
                    <RemoveButton label={`不合格の${index + 1}行目を削除`} onClick={() => defects.remove(index)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <div className="border-t p-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => defects.append({ type: "DIMENSION", quantity: "", notes: "" }, { shouldFocus: false })}
          >
            <Plus />
            不合格を追加
          </Button>
        </div>
      </section>
      <FormSection title="備考">
        <TextareaField
          control={control}
          name="notes"
          label="備考"
          hint={type === "FINAL" ? "検査成績書に印刷されます" : undefined}
          className="sm:col-span-2"
        />
      </FormSection>
    </EntityForm>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
      <Trash2 />
    </Button>
  );
}

/** 規格と測定値がそろえば自動の判定を表示し、そろわなければ選択欄を出す */
function JudgementCell({ control, index }: { control: FormControl; index: number }) {
  const line = useWatch({ control, name: `measurements.${index}` });
  const number = (value: string) => (/^\d+(\.\d+)?$/.test(value.normalize("NFKC").trim()) ? value.normalize("NFKC").trim() : null);
  const values = {
    lowerLimit: number(line.lowerLimit),
    upperLimit: number(line.upperLimit),
    measuredValue: number(line.measuredValue),
  };
  const hasLimit = line.lowerLimit !== "" || line.upperLimit !== "";
  const passed = judgeMeasurement({ ...values, judgement: line.judgement });
  return (
    <TableCell className="align-top">
      {hasLimit ? (
        <span className="inline-flex h-9 items-center">
          {values.measuredValue === null ? (
            <span className="text-muted-foreground">–</span>
          ) : (
            <StatusBadge tone={passed ? "success" : "danger"}>{passed ? "合格" : "不合格"}</StatusBadge>
          )}
        </span>
      ) : (
        <CellSelect
          control={control}
          name={`measurements.${index}.judgement`}
          label={`${index + 1}行目の判定`}
          options={[
            { value: "PASS", label: "合格" },
            { value: "FAIL", label: "不合格" },
          ]}
        />
      )}
    </TableCell>
  );
}

type CellProps = { control: FormControl; name: FieldPath<InspectionFormValues>; label: string };

function Cell({ control, name, label, numeric = false }: CellProps & { numeric?: boolean }) {
  const { field, fieldState } = useController({ control, name });
  return (
    <TableCell className="align-top">
      <Input
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        inputMode={numeric ? "decimal" : undefined}
        className={numeric ? "text-right tabular-nums" : undefined}
        {...field}
        value={field.value as string}
      />
      <CellError message={fieldState.error?.message} />
    </TableCell>
  );
}

function CellSelect({ control, name, label, options }: CellProps & { options: { value: string; label: string }[] }) {
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name });
  return (
    <>
      <Select value={value as string} onValueChange={onChange}>
        <SelectTrigger ref={ref} aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CellError message={fieldState.error?.message} />
    </>
  );
}
