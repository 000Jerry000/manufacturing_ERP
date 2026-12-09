"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { createEmployeeAction, updateEmployeeAction } from "@/features/employees/actions";
import {
  EMPLOYMENT_TYPE_LABELS,
  type EmployeeFormValues,
  createEmployeeSchema,
} from "@/features/employees/schema";
import { hoursText } from "@/features/schedules/schedule";
import { CODE_HINT, optionsOf, selectableOptions } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type EmployeeFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  departments: { id: string; name: string }[];
  patterns: { id: string; name: string; startTime: string; endTime: string; breakMinutes: number }[];
  defaultValues: EmployeeFormValues;
};

export function EmployeeForm({ editing, departments, patterns, defaultValues }: EmployeeFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(createEmployeeSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateEmployeeAction, { id: editing.id, version: editing.version, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("社員の登録内容を変更しました");
      router.push(`/employees/${editing.id}`);
      return;
    }
    const result = await send(createEmployeeAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`社員を登録しました(${result.data.code})`);
    router.push(`/employees/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/employees/${editing.id}` : "/employees"}
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="社員番号"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <TextField control={control} name="hireDate" label="入社日" required type="date" />
        <TextField control={control} name="name" label="氏名" required placeholder="例: 山田 太郎" />
        <TextField control={control} name="nameKana" label="フリガナ" required placeholder="例: ヤマダ タロウ" />
        <SelectField
          control={control}
          name="departmentId"
          label="部署"
          required
          options={departments.map(({ id, name }) => ({ value: id, label: name }))}
        />
        <TextField control={control} name="position" label="役職" />
        <SelectField
          control={control}
          name="employmentType"
          label="雇用形態"
          required
          options={optionsOf(EMPLOYMENT_TYPE_LABELS)}
        />
        <SelectField
          control={control}
          name="workPatternId"
          label="いつもの勤務"
          hint="未設定なら会社の所定の勤務時間。パートは、決まった時間なしになります"
          options={selectableOptions(patterns.map((row) => ({ id: row.id, name: `${row.name}(${hoursText(row)})` })))}
        />
      </FormSection>
      <FormSection title="社内連絡先">
        <TextField control={control} name="email" label="メールアドレス" type="email" />
        <TextField control={control} name="phone" label="電話番号" inputMode="tel" hint="社用携帯など" />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
