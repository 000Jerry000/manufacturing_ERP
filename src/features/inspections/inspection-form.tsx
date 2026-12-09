"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type Control, type FieldPath, useController, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { CellError } from "@/components/common/lines-editor";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableHead } from "@/components/ui/table";
import { limitsText } from "@/features/inspection-standards/columns";
import { createInspectionAction, updateInspectionAction } from "@/features/inspections/actions";
import type { StandardNotice } from "@/features/inspections/form-values";
import {
  type InspectionFormValues,
  JUDGEMENT_LABELS,
  REJECT_DISPOSITION_LABELS,
  REJECT_SCOPE_LABELS,
  inspectionSchema,
  judgeMeasurement,
} from "@/features/inspections/schema";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { formatDecimal } from "@/lib/format";
import { useSend } from "@/lib/use-send";

const EMPTY_MEASUREMENT: InspectionFormValues["measurements"][number] = {
  standardItemId: "",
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
  /** 不良の分類 */
  defects: { id: string; name: string }[];
  /** 検査基準を決めている品目だけで渡す。その項目と規格は変えられない */
  standard: StandardNotice | null;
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
  defects: categories,
  standard,
  cancelHref,
}: InspectionFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(inspectionSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const measurements = useFieldArray({ control, name: "measurements" });
  const defects = useFieldArray({ control, name: "defects" });
  const { type } = defaultValues;
  const listError = formState.errors.measurements?.root?.message ?? formState.errors.measurements?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = editing
      ? await send(updateInspectionAction, { ...editing, values })
      : await send(createInspectionAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(editing ? "検査を保存しました" : "検査を登録しました。内容を確認して承認を申請してください。");
    const id = editing?.id ?? (result.data as { id: string }).id;
    router.push(`/inspections/${id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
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
              : `${formatDecimal(available)}${unit}のうち、検査した数${standard ? `(${samplingHint(standard, unit)})` : ""}`
          }
        />
      </FormSection>

      <section className="border-b">
        <div className="px-6 pt-6 pb-3">
          <h2 className="font-bold">測定の結果</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {standard
              ? `検査基準の第${standard.revision}版の項目です。不良率が${formatDecimal(standard.allowedDefectRate)}%以下で、すべての項目が合格なら、検査を合格にします。`
              : "規格と測定値を入力すると、自動で判定します。外観など数値で測らない項目は、規格を空欄にして判定を選びます。"}
          </p>
        </div>
        <FormTable>
          <FormHead>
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
          </FormHead>
          <FormBody>
            {measurements.fields.map((field, index) => {
              const item = standard?.items.find((row) => row.id === field.standardItemId);
              const hasLimit = field.lowerLimit !== "" || field.upperLimit !== "";
              return (
                <FormRow key={field.id}>
                  {item ? (
                    <FormCell span="main" colSpan={4} className="whitespace-normal">
                      <span className="font-medium">{field.name}</span>
                      {item.method && <span className="ml-2 text-xs text-muted-foreground">{item.method}</span>}
                      <span className="block text-sm text-muted-foreground">
                        {[
                          limitsText({
                            lowerLimit: field.lowerLimit || null,
                            upperLimit: field.upperLimit || null,
                            unit: field.unit,
                          }),
                          item.criteria,
                        ]
                          .filter(Boolean)
                          .join(" / ")}
                      </span>
                    </FormCell>
                  ) : (
                    <>
                      <Cell
                        control={control}
                        name={`measurements.${index}.name`}
                        head="検査項目"
                        wide
                        label={`${index + 1}行目の検査項目`}
                      />
                      <Cell
                        control={control}
                        name={`measurements.${index}.lowerLimit`}
                        head="下限"
                        label={`${index + 1}行目の下限`}
                        numeric
                      />
                      <Cell
                        control={control}
                        name={`measurements.${index}.upperLimit`}
                        head="上限"
                        label={`${index + 1}行目の上限`}
                        numeric
                      />
                      <Cell
                        control={control}
                        name={`measurements.${index}.unit`}
                        head="単位"
                        label={`${index + 1}行目の単位`}
                      />
                    </>
                  )}
                  {item && !hasLimit ? (
                    <FormCell label="測定値" className="text-right text-muted-foreground">–</FormCell>
                  ) : (
                    <Cell
                      control={control}
                      name={`measurements.${index}.measuredValue`}
                      head="測定値"
                      label={`${index + 1}行目の測定値`}
                      numeric
                    />
                  )}
                  <JudgementCell control={control} index={index} />
                  <Cell
                    control={control}
                    name={`measurements.${index}.notes`}
                    head="備考"
                    wide
                    label={`${index + 1}行目の備考`}
                  />
                  <FormCell span="corner">
                    {!item && (
                      <RemoveButton
                        label={`検査項目の${index + 1}行目を削除`}
                        onClick={() => measurements.remove(index)}
                      />
                    )}
                  </FormCell>
                </FormRow>
              );
            })}
          </FormBody>
        </FormTable>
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
          <FormTable>
            <FormHead>
              <TableHead className="w-44 min-w-44">不良の分類</TableHead>
              <TableHead className="w-36 min-w-36">数量({unit})</TableHead>
              <TableHead className="min-w-60">内容</TableHead>
              <TableHead className="w-12 min-w-12">
                <span className="sr-only">行の操作</span>
              </TableHead>
            </FormHead>
            <FormBody>
              {defects.fields.map((field, index) => (
                <FormRow key={field.id}>
                  <FormCell label="不良の分類">
                    <CellSelect
                      control={control}
                      name={`defects.${index}.defectCategoryId`}
                      label={`${index + 1}行目の不良の分類`}
                      options={categories.map((row) => ({ value: row.id, label: row.name }))}
                    />
                  </FormCell>
                  <Cell
                    control={control}
                    name={`defects.${index}.quantity`}
                    head="数量"
                    label={`${index + 1}行目の不合格数`}
                    numeric
                  />
                  <Cell
                    control={control}
                    name={`defects.${index}.notes`}
                    head="内容"
                    wide
                    label={`${index + 1}行目の不良の内容`}
                  />
                  <FormCell span="corner">
                    <RemoveButton label={`不合格の${index + 1}行目を削除`} onClick={() => defects.remove(index)} />
                  </FormCell>
                </FormRow>
              ))}
            </FormBody>
          </FormTable>
        )}
        <div className="border-t p-4">
          <Button
            type="button"
            variant="outline"
            disabled={categories.length === 0}
            onClick={() =>
              defects.append({ defectCategoryId: categories[0]!.id, quantity: "", notes: "" }, { shouldFocus: false })
            }
          >
            <Plus />
            不合格を追加
          </Button>
        </div>
      </section>
      {type === "RECEIVING" && (
        <FormSection title="不合格品の扱い" columns={2}>
          <SelectField
            control={control}
            name="rejectScope"
            label="在庫から除く範囲"
            hint={`抜き取りで不合格になったときは、ロット全体(${formatDecimal(available)}${unit})を不合格にできます。全数を選別した場合は、検査数を選別した数にして、不合格数だけを除きます`}
            options={optionsOf(REJECT_SCOPE_LABELS)}
          />
          <SelectField
            control={control}
            name="disposition"
            label="除いた品物の扱い"
            hint="不合格がある場合に選びます。承認すると、返品なら仕入先への返品を記録し(代替品は発注残に戻します)、廃棄なら在庫の調整として記録します"
            options={optionsOf(REJECT_DISPOSITION_LABELS)}
          />
        </FormSection>
      )}
      <FormSection title="備考">
        <TextareaField
          control={control}
          name="notes"
          label="備考"
          hint={`規格を外れたものをそのまま使うときは、特別採用とする理由を入力します${type === "FINAL" ? "。検査成績書に印刷されます" : ""}`}
          className="sm:col-span-2"
        />
      </FormSection>
    </EntityForm>
  );
}

const samplingHint = (standard: StandardNotice, unit: string) =>
  standard.sampleSize
    ? `検査基準では${formatDecimal(standard.sampleSize)}${unit}を抜き取ります`
    : "検査基準では全数を検査します";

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
    <FormCell label="判定">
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
          options={optionsOf(JUDGEMENT_LABELS)}
        />
      )}
    </FormCell>
  );
}

type CellProps = { control: FormControl; name: FieldPath<InspectionFormValues>; label: string };

function Cell({ head, wide = false, ...props }: CellProps & { numeric?: boolean; head: string; wide?: boolean }) {
  return (
    <FormCell label={head} span={wide ? "wide" : "normal"}>
      <CellInput {...props} />
    </FormCell>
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
