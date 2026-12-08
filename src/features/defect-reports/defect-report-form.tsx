"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { createDefectReportAction, updateDefectReportAction } from "@/features/defect-reports/actions";
import { DEFECT_SOURCE_LABELS, type DefectReportFormValues, defectReportSchema } from "@/features/defect-reports/schema";
import { type InspectedItemOption, lookupInspectedItemsAction } from "@/features/inspection-standards/actions";
import { lookupCustomersAction, lookupEmployeesAction, lookupSuppliersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type DefectReportFormProps = {
  editing?: { id: string; version: number };
  defaultValues: DefectReportFormValues;
  item: InspectedItemOption | null;
  reporter: LookupOption | null;
  customer?: LookupOption | null;
  supplier?: LookupOption | null;
  categories: { value: string; label: string }[];
  cancelHref: string;
};

export function DefectReportForm({
  editing,
  defaultValues,
  item: initialItem,
  reporter,
  customer = null,
  supplier = null,
  categories,
  cancelHref,
}: DefectReportFormProps) {
  const router = useRouter();
  const send = useSend();
  const [item, setItem] = useState(initialItem);
  const form = useForm({ resolver: zodResolver(defectReportSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const source = useWatch({ control, name: "source" });
  // 検査か作業実績から報告するときは、品目と製造番号を元の記録に合わせる
  const isLinked = defaultValues.inspectionId !== "" || defaultValues.workLogId !== "";

  const onSubmit = form.handleSubmit(async (values) => {
    const result = editing
      ? await send(updateDefectReportAction, { ...editing, values })
      : await send(createDefectReportAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(editing ? "不適合を保存しました" : "不適合を報告しました。原因を調べて、対策を登録してください。");
    router.push(`/defect-reports/${editing?.id ?? (result.data as { id: string }).id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel={editing ? "保存する" : "報告する"}
      cancelHref={cancelHref}
      className="max-w-5xl"
    >
      <FormSection title="見つけた場面と対象" columns={3}>
        {!isLinked && (
          <SelectField
            control={control}
            name="source"
            label="見つけた場面"
            required
            options={optionsOf(DEFECT_SOURCE_LABELS)}
          />
        )}
        <TextField control={control} name="occurredOn" label="発生日" required type="date" />
        <LookupField
          control={control}
          name="itemId"
          label="品目"
          required
          initialOption={initialItem}
          readOnly={isLinked}
          load={(query) => lookupInspectedItemsAction({ query })}
          onSelect={setItem}
        />
        {!isLinked && (
          <TextField
            control={control}
            name="productionNumber"
            label="製造番号"
            hint="分かる場合に入力します。製造の記録をたどれるようになります"
          />
        )}
        {!isLinked && source === "CUSTOMER" && (
          <LookupField
            control={control}
            name="customerId"
            label="得意先"
            required
            initialOption={customer}
            load={(query) => lookupCustomersAction({ query })}
          />
        )}
        {!isLinked && item?.type === "MATERIAL" && (
          <LookupField
            control={control}
            name="supplierId"
            label="仕入先"
            initialOption={supplier}
            load={(query) => lookupSuppliersAction({ query })}
          />
        )}
      </FormSection>
      <FormSection title="不適合の内容" columns={3}>
        <SelectField control={control} name="defectCategoryId" label="不良の分類" required options={categories} />
        <TextField control={control} name="quantity" label="数量" required inputMode="decimal" suffix={item?.unit} />
        <LookupField
          control={control}
          name="reporterId"
          label="報告した人"
          required
          initialOption={reporter}
          load={(query) => lookupEmployeesAction({ query })}
        />
        <TextareaField
          control={control}
          name="description"
          label="不適合の内容"
          required
          hint="どこが、どのように基準と違うかを入力します"
          className="sm:col-span-2 lg:col-span-3"
        />
      </FormSection>
    </EntityForm>
  );
}
