"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormSection, NumberField, SaveBar } from "@/components/common/form-controls";
import { Panel } from "@/components/common/panel";
import { updateSystemSettingAction } from "@/features/settings/actions";
import { SYSTEM_SETTING_LABELS, type SystemSettingInput, systemSettingSchema } from "@/features/settings/system-schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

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
  const send = useSend();
  const form = useForm({ resolver: zodResolver(systemSettingSchema), defaultValues: setting, disabled: !canEdit });
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(updateSystemSettingAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    form.reset(values);
    toast.success("業務の基準を変更しました");
  });

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-4xl">
      <Panel>
        <div>
          {SECTIONS.map(({ title, fields }) => (
            <FormSection key={title} title={title}>
              {fields.map(({ name, hint }) => (
                <NumberField
                  key={name}
                  control={form.control}
                  name={name}
                  label={SYSTEM_SETTING_LABELS[name]}
                  required
                  hint={hint}
                />
              ))}
            </FormSection>
          ))}
        </div>
        {canEdit && <SaveBar isDirty={isDirty} isPending={isSubmitting} errors={errors} onReset={() => form.reset()} />}
      </Panel>
    </form>
  );
}
