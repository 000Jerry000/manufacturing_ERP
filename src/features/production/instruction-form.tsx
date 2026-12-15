"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import type { ProcessOption } from "@/features/process-steps/schema";
import { StepsEditor } from "@/features/process-steps/steps-editor";
import { createInstructionAction, previewInstructionAction, updateInstructionAction } from "@/features/production/actions";
import { PlanPreview, type PlanPreviewData } from "@/features/production/plan-form";
import {
  type InstructionFormValues,
  PRIORITY_LABELS,
  SCHEDULE_LABELS,
  instructionSchema,
} from "@/features/production/schema";
import { optionsOf, selectableOptions } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type InstructionFormProps = {
  editing?: { id: string; version: number };
  defaultValues: InstructionFormValues;
  product: string;
  unit: string;
  /** 工程の初期値をどこから写したか */
  source: string;
  processes: ProcessOption[];
  suppliers: LookupOption[];
  employees: LookupOption[];
  departments: { id: string; name: string }[];
  manager: LookupOption | null;
  /** 指示書を発行する権限があるか */
  canRelease: boolean;
  cancelHref: string;
  today: string;
};

/** 見積の工程を写した指示書。工程は、製品の登録内容を変えずに、この指示書だけで直せる */
export function InstructionForm({ editing, defaultValues, canRelease, cancelHref, ...props }: InstructionFormProps) {
  const send = useSend();
  const router = useRouter();
  const [release, setRelease] = useState(canRelease);
  const [preview, setPreview] = useState<PlanPreviewData | null>(null);
  const [isPreviewing, startPreview] = useTransition();
  const form = useForm({ resolver: zodResolver(instructionSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const isBackward = useWatch({ control, name: "schedule" }) === "BACKWARD";
  const stepsError = formState.errors.steps?.root?.message ?? formState.errors.steps?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateInstructionAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("指示書を変更しました");
      router.push(`/production-orders/${editing.id}`);
      return;
    }
    const result = await send(createInstructionAction, { values, release });
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`指示書を${release ? "発行" : "登録"}しました(${result.data.number})`);
    router.push(`/production-orders/${result.data.id}`);
  });

  const onPreview = form.handleSubmit((values) =>
    startPreview(async () => {
      const result = await previewInstructionAction({ values, editingId: editing?.id });
      if (result.ok) setPreview(result.data);
      else applyActionErrors(form, result);
    }),
  );

  return (
    <FormProvider {...form}>
      <EntityForm
        onSubmit={onSubmit}
        state={formState}
        submitLabel={editing ? "変更を保存" : release ? "指示書を発行する" : "指示書を登録する"}
        cancelHref={cancelHref}
        className="max-w-7xl"
      >
        <FormSection title="作るもの" description={props.product} columns={3}>
          <TextField control={control} name="quantity" label="数量" required inputMode="decimal" suffix={props.unit} />
          <TextField control={control} name="dueDate" label="完成が必要な日" required type="date" />
          <SelectField control={control} name="priority" label="優先度" required options={optionsOf(PRIORITY_LABELS)} />
        </FormSection>
        <section className="@container border-b px-6 py-5">
          <h2 className="font-bold">工程</h2>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">{props.source}</p>
          <StepsEditor
            path="steps"
            mode="instruction"
            processes={props.processes}
            suppliers={props.suppliers}
            employees={props.employees}
            unit={props.unit}
          />
          {stepsError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {stepsError}
            </p>
          )}
        </section>
        <FormSection
          title="日程"
          description="工程の時間と外注日数から、工程ごとの予定日を計算します。土日と休業日は除きます。"
          columns={3}
        >
          <SelectField
            control={control}
            name="schedule"
            label="日程の決め方"
            required
            options={optionsOf(SCHEDULE_LABELS)}
          />
          <TextField
            control={control}
            name="baseDate"
            label={isBackward ? "完了予定日" : "開始予定日"}
            required
            type="date"
          />
          <div className="self-end">
            <Button type="button" variant="outline" onClick={onPreview} disabled={isPreviewing}>
              {isPreviewing ? <Loader2 className="animate-spin" /> : <CalendarClock />}
              予定日を確認
            </Button>
          </div>
        </FormSection>
        {preview && <PlanPreview preview={preview} today={props.today} />}
        <FormSection title="担当と備考" columns={3}>
          <SelectField
            control={control}
            name="departmentId"
            label="担当部署"
            options={selectableOptions(props.departments)}
          />
          <LookupField
            control={control}
            name="managerId"
            label="責任者"
            initialOption={props.manager}
            load={(query) => lookupEmployeesAction({ query })}
          />
          <TextareaField
            control={control}
            name="notes"
            label="備考"
            className="sm:col-span-2 lg:col-span-3"
            hint="指示書に印刷されます"
          />
        </FormSection>
        {!editing && canRelease && (
          <div className="flex items-start gap-3 border-b px-6 py-4 text-sm">
            <Switch id="release" checked={release} onCheckedChange={setRelease} />
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              <label htmlFor="release" className="font-medium">
                登録と同時に指示書を発行する
              </label>
              <span className="text-muted-foreground">発行すると、現場の担当者に知らせ、工数を入力できるようになります</span>
            </div>
          </div>
        )}
      </EntityForm>
    </FormProvider>
  );
}
