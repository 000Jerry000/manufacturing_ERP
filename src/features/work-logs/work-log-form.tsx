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
} from "@/components/common/form-controls";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { ItemLookupOption, LookupOption } from "@/features/lookup/types";
import { lookupOperationsAction, recordWorkAction } from "@/features/work-logs/actions";
import {
  DEFECT_TYPE_LABELS,
  WORK_TYPE_LABELS,
  type WorkLogFormValues,
  workLogSchema,
} from "@/features/work-logs/schema";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";

type WorkLogFormProps = {
  defaultValues: WorkLogFormValues;
  operation: ItemLookupOption | null;
  employee: LookupOption | null;
  /** 工程を管理する人は、ほかの社員の分も登録できる */
  canChooseEmployee: boolean;
  returnTo: string;
};

export function WorkLogForm({ defaultValues, operation, employee, canChooseEmployee, returnTo }: WorkLogFormProps) {
  const router = useRouter();
  const [unit, setUnit] = useState(operation?.unit ?? "");
  const form = useForm({ resolver: zodResolver(workLogSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const defectQuantity = useWatch({ control, name: "defectQuantity" });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await recordWorkAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("作業実績を登録しました");
    router.push(returnTo);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
      submitLabel="実績を登録"
      cancelHref={returnTo}
    >
      <FormSection title="作業の内容">
        <LookupField
          control={control}
          name="operationId"
          label="製造指示と工程"
          required
          hint="製造番号、製品名、工程名で検索できます"
          className="sm:col-span-2"
          initialOption={operation}
          load={(query) => lookupOperationsAction({ query })}
          onSelect={(option) => setUnit(option?.unit ?? "")}
        />
        <LookupField
          control={control}
          name="employeeId"
          label="作業した人"
          required
          initialOption={employee}
          load={(query) => lookupEmployeesAction({ query })}
          readOnly={!canChooseEmployee}
        />
        <TextField control={control} name="workDate" label="作業日" required type="date" />
        <SelectField
          control={control}
          name="workType"
          label="作業の種類"
          required
          options={optionsOf(WORK_TYPE_LABELS)}
        />
        <TextField
          control={control}
          name="minutes"
          label="作業時間"
          required
          inputMode="numeric"
          suffix="分"
          hint="休憩を除いた時間"
        />
      </FormSection>
      <FormSection title="出来高" description="この作業でできた分だけを入力します。段取りだけの場合は空欄にします。">
        <TextField control={control} name="goodQuantity" label="良品数" inputMode="decimal" suffix={unit} />
        <TextField control={control} name="defectQuantity" label="不良数" inputMode="decimal" suffix={unit} />
        {defectQuantity !== "" && defectQuantity !== "0" && (
          <SelectField
            control={control}
            name="defectType"
            label="不良の種類"
            required
            options={[{ value: "NONE", label: "選択してください" }, ...optionsOf(DEFECT_TYPE_LABELS)]}
          />
        )}
        <SelectField
          control={control}
          name="complete"
          label="この工程"
          options={[
            { value: "NO", label: "まだ続く" },
            { value: "YES", label: "これで完了にする" },
          ]}
        />
        <TextField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
