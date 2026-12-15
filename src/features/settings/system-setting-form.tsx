"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { type Control, useController, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormSection, NumberField, SaveBar } from "@/components/common/form-controls";
import { Panel } from "@/components/common/panel";
import { Switch } from "@/components/ui/switch";
import { updateSystemSettingAction } from "@/features/settings/actions";
import {
  type FlowSetting,
  SYSTEM_SETTING_LABELS,
  type SystemSettingInput,
  systemSettingSchema,
} from "@/features/settings/system-schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type Field = {
  name: Exclude<keyof SystemSettingInput, keyof FlowSetting>;
  hint: string;
};

/** オンとオフの、それぞれの進め方 */
const FLOW_FIELDS: { name: keyof FlowSetting; on: string; off: string }[] = [
  {
    name: "usesFlowMenu",
    on: "見積・受注、① 社内加工、② 外注加工・発注、売上・請求・入金、③ 集計の順に、メニューとホームを並べます",
    off: "販売、生産、購買、在庫など、部門ごとの業務に分けてメニューを並べます",
  },
  {
    name: "requiresQuotationApproval",
    on: "見積は、承認を受けてから得意先に渡します",
    off: "見積は、作った人が確定すると、そのまま得意先に渡せます",
  },
  {
    name: "requiresPurchaseApproval",
    on: "発注は、承認を受けてから注文書を渡します",
    off: "発注は、作った人が注文書を発行すると、発注済になります",
  },
  {
    name: "linksInventory",
    on: "受注のための製造でも、部材の出庫、完成品の入庫、出荷で在庫を動かします",
    off: "受注のための製造と出荷では在庫を動かさず、在庫は別に管理します。この設定は、これから登録する受注に使います",
  },
  {
    name: "requiresFinalInspection",
    on: "すべての工程が終わったあと、最終検査の承認で完成にします",
    off: "在庫を動かさない製造では、最後の工程が終わると、そのまま完成にします",
  },
  {
    name: "linksAttendance",
    on: "出勤と退勤の時刻の外や、休暇の日の作業時間は、登録できないようにします",
    off: "作業時間は、勤怠の記録と照らし合わせずに登録できます",
  },
];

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
    fields: [
      {
        name: "quotationValidDays",
        hint: "見積を作るときの、有効期限の初期値です。見積ごとに変えられます",
      },
      {
        name: "quotationProfitRate",
        hint: "工程ごとの見積計算で、加工費、外注費、材料費の合計に加える割合の初期値です。明細ごとに変えられます",
      },
    ],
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
          <section className="border-b px-4 py-5 sm:px-6">
            <h2 className="text-[15px] font-bold">業務の進め方</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              使わない確認の手順や、ほかの業務との連動を省けます。途中の伝票は、あとから変えても、そのまま続けられます。
            </p>
            <ul className="mt-3 divide-y">
              {FLOW_FIELDS.map((field) => (
                <FlowField key={field.name} control={form.control} canEdit={canEdit} {...field} />
              ))}
            </ul>
          </section>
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

type FlowFieldProps = {
  control: Control<SystemSettingInput>;
  canEdit: boolean;
  name: keyof FlowSetting;
  on: string;
  off: string;
};

function FlowField({ control, canEdit, name, on, off }: FlowFieldProps) {
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name });
  const error = fieldState.error?.message;
  return (
    <li className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0 text-sm">
        <label htmlFor={name} className="font-medium">
          {SYSTEM_SETTING_LABELS[name]}
        </label>
        <p id={`${name}-hint`} className="mt-0.5 text-[13px] text-muted-foreground">
          {value ? on : off}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <Switch
        ref={ref}
        id={name}
        checked={value}
        disabled={!canEdit}
        onCheckedChange={onChange}
        aria-describedby={`${name}-hint`}
        aria-invalid={!!error || undefined}
      />
    </li>
  );
}
