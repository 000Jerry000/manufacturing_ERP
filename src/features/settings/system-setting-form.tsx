"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateSystemSettingAction } from "@/features/settings/actions";
import { SYSTEM_SETTING_LABELS, type SystemSettingInput, systemSettingSchema } from "@/features/settings/system-schema";
import { applyActionErrors } from "@/lib/form-errors";

type Field = { name: keyof SystemSettingInput; hint: string };

const SECTIONS: { title: string; fields: Field[] }[] = [
  {
    title: "勤怠と作業",
    fields: [
      { name: "overtimeLimitHours", hint: "超えた人を、勤怠の分析と経営ダッシュボードで示します" },
      { name: "efficiencyAlertRate", hint: "下回った工程と社員を、労務の分析で目立たせます" },
    ],
  },
  {
    title: "在庫と購買",
    fields: [
      { name: "slowMovingDays", hint: "この日数のあいだ出庫がない在庫を、滞留として示します" },
      { name: "reorderUsageDays", hint: "直近のこの日数に使った数から、材料の発注点の目安を計算します" },
    ],
  },
  {
    title: "販売",
    fields: [{ name: "quotationValidDays", hint: "見積を作るときの、有効期限の初期値です。見積ごとに変えられます" }],
  },
];

export function SystemSettingForm({ setting, canEdit }: { setting: SystemSettingInput; canEdit: boolean }) {
  const form = useForm({ resolver: zodResolver(systemSettingSchema), defaultValues: setting, disabled: !canEdit });
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await updateSystemSettingAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    form.reset(values);
    toast.success("業務の基準を変更しました");
  });

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-4xl rounded-lg border bg-card">
      {SECTIONS.map(({ title, fields }) => (
        <section key={title} className="border-b p-6">
          <h2 className="mb-4 font-bold">{title}</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {fields.map(({ name, hint }) => (
              <FormField key={name} id={name} label={SYSTEM_SETTING_LABELS[name]} required hint={hint} error={errors[name]?.message}>
                <Input
                  type="number"
                  min={1}
                  {...fieldAria(name, errors[name]?.message, hint)}
                  {...form.register(name, { valueAsNumber: true })}
                />
              </FormField>
            ))}
          </div>
        </section>
      ))}
      {canEdit && (
        <div className="flex justify-end gap-2 bg-muted/40 px-6 py-3">
          <Button type="button" variant="outline" disabled={!isDirty || isSubmitting} onClick={() => form.reset()}>
            元に戻す
          </Button>
          <Button type="submit" disabled={!isDirty || isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            変更を保存
          </Button>
        </div>
      )}
    </form>
  );
}
