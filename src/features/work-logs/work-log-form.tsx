"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Control, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { ItemLookupOption, LookupOption } from "@/features/lookup/types";
import { lookupOperationsAction, recordWorkAction, updateWorkAction } from "@/features/work-logs/actions";
import {
  type CorrectWorkFormValues,
  WORK_TYPE_LABELS,
  type WorkLogFormValues,
  correctWorkSchema,
  workLogSchema,
} from "@/features/work-logs/schema";
import { workTimesOf } from "@/features/work-logs/times";
import { NOT_SELECTED, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type SharedProps = {
  defects: { id: string; name: string }[];
  employee: LookupOption | null;
  /** 工程を管理する人は、ほかの社員の分も登録できる */
  canChooseEmployee: boolean;
};

type WorkLogFormProps = SharedProps & {
  defaultValues: WorkLogFormValues;
  operation: ItemLookupOption | null;
  returnTo: string;
};

export function WorkLogForm({ defaultValues, operation, returnTo, ...shared }: WorkLogFormProps) {
  const router = useRouter();
  const send = useSend();
  const [unit, setUnit] = useState(operation?.unit ?? "");
  const form = useForm({ resolver: zodResolver(workLogSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(recordWorkAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("作業実績を登録しました");
    router.push(returnTo);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="実績を登録"
      cancelHref={returnTo}
    >
      <FormSection title="作業した工程">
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
      </FormSection>
      <WorkFields control={control as unknown as Control<SharedValues>} unit={unit} {...shared} />
      <FormSection title="工程の状況">
        <SelectField
          control={control}
          name="complete"
          label="この工程"
          options={[
            { value: "NO", label: "まだ続く" },
            { value: "YES", label: "これで完了にする" },
          ]}
        />
      </FormSection>
    </EntityForm>
  );
}

type CorrectWorkFormProps = SharedProps & {
  log: { id: string; version: number };
  unit: string;
  defaultValues: CorrectWorkFormValues;
};

/** 登録した実績の訂正。理由を、変更の前後の内容と一緒に残す */
export function CorrectWorkForm({ log, unit, defaultValues, ...shared }: CorrectWorkFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(correctWorkSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const back = `/work-logs/${log.id}`;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(updateWorkAction, { ...log, values });
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("作業実績を訂正しました");
    router.push(back);
  });

  return (
    <EntityForm onSubmit={onSubmit} state={formState} submitLabel="訂正を保存" cancelHref={back}>
      <WorkFields control={control as unknown as Control<SharedValues>} unit={unit} {...shared} />
      <FormSection title="訂正の理由">
        <TextareaField
          control={control}
          name="reason"
          label="理由"
          required
          hint="変更した内容と一緒に、履歴に残ります"
          className="sm:col-span-2"
        />
      </FormSection>
    </EntityForm>
  );
}

/** 登録と訂正のどちらのフォームにもある項目 */
type SharedValues = Omit<CorrectWorkFormValues, "reason">;

function WorkFields({
  control,
  unit,
  employee,
  canChooseEmployee,
  defects,
}: SharedProps & { control: Control<SharedValues>; unit: string }) {
  const defectQuantity = useWatch({ control, name: "defectQuantity" });
  return (
    <>
      <FormSection title="作業した人と時間" columns={3}>
        <LookupField
          control={control}
          name="employeeId"
          label="作業した人"
          required
          className="sm:col-span-2"
          initialOption={employee}
          load={(query) => lookupEmployeesAction({ query })}
          readOnly={!canChooseEmployee}
        />
        <SelectField
          control={control}
          name="workType"
          label="作業の種類"
          required
          options={optionsOf(WORK_TYPE_LABELS)}
        />
        <TextField control={control} name="workDate" label="作業日" required type="date" hint="作業を始めた日" />
        <TextField control={control} name="startTime" label="開始時刻" required type="time" />
        <TextField
          control={control}
          name="endTime"
          label="終了時刻"
          required
          type="time"
          hint="開始より前の時刻は、翌日とみなします"
        />
        <TextField control={control} name="breakMinutes" label="休憩時間" required inputMode="numeric" suffix="分" />
        <WorkedTime control={control} />
      </FormSection>
      <FormSection title="出来高" description="この作業でできた分だけを入力します。段取りだけの場合は空欄にします。">
        <TextField control={control} name="goodQuantity" label="良品数" inputMode="decimal" suffix={unit} />
        <TextField control={control} name="defectQuantity" label="不良数" inputMode="decimal" suffix={unit} />
        {defectQuantity !== "" && defectQuantity !== "0" && (
          <SelectField
            control={control}
            name="defectCategoryId"
            label="不良の分類"
            required
            options={[
              { value: NOT_SELECTED, label: "選択してください" },
              ...defects.map((row) => ({ value: row.id, label: row.name })),
            ]}
          />
        )}
        <TextField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </>
  );
}

/** 入力した時刻から計算した、実際の作業時間 */
function WorkedTime({ control }: { control: Control<SharedValues> }) {
  const [workDate, startTime, endTime, breakMinutes] = useWatch({
    control,
    name: ["workDate", "startTime", "endTime", "breakMinutes"],
  });
  const minutes =
    workDate && startTime && endTime && /^\d+$/.test(breakMinutes)
      ? workTimesOf({ workDate, startTime, endTime, breakMinutes: Number(breakMinutes) }).minutes
      : null;
  return (
    <div className="sm:col-span-2">
      <p className="text-sm font-medium">実際の作業時間</p>
      <output className="mt-2 block text-lg font-bold tabular-nums">
        {minutes === null || minutes < 1 ? "–" : `${minutes}分`}
      </output>
      <p className="text-xs text-muted-foreground">開始から終了までの時間から、休憩を引いた時間です。</p>
    </div>
  );
}
