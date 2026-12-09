"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormSection, NumberField, SaveBar, SelectField, TextField } from "@/components/common/form-controls";
import { Panel } from "@/components/common/panel";
import { updateCompanySettingAction } from "@/features/settings/actions";
import {
  COMPANY_SETTING_LABELS,
  type CompanySettingInput,
  companySettingSchema,
} from "@/features/settings/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type MinutesFieldName = "breakMinutes" | "breakAfterMinutes" | "overtimeAfterMinutes";
type TextFieldName = Exclude<keyof CompanySettingInput, "fiscalYearStartMonth" | "bankAccountType" | MinutesFieldName>;

type TextFieldConfig = {
  name: TextFieldName;
  required?: boolean;
  hint?: string;
  wide?: boolean;
  type?: "time" | "email";
  inputMode?: "decimal";
};

const COMPANY_FIELDS: TextFieldConfig[] = [
  { name: "name", required: true },
  { name: "nameKana" },
  { name: "representative" },
  { name: "postalCode", required: true, hint: "例: 123-4567" },
  { name: "address", required: true, wide: true },
  { name: "phone", required: true },
  { name: "fax" },
  { name: "email", type: "email" },
];

const BANK_FIELDS: TextFieldConfig[] = [{ name: "bankName" }, { name: "bankBranch" }];

const ACCOUNT_FIELDS: TextFieldConfig[] = [
  { name: "bankAccountNumber", hint: "7桁の半角数字" },
  { name: "bankAccountHolder" },
];

const WORK_FIELDS: TextFieldConfig[] = [
  { name: "workStartTime", required: true, type: "time", hint: "これより後の出勤を遅刻として数えます" },
  { name: "workEndTime", required: true, type: "time", hint: "これより前の退勤を早退として数えます" },
];

const SUPPLIER_FIELDS: TextFieldConfig[] = [
  {
    name: "supplierOnTimeTarget",
    required: true,
    inputMode: "decimal",
    hint: "納期までに届いた明細の割合。これ以上なら達成とします",
  },
  {
    name: "supplierDefectLimit",
    required: true,
    inputMode: "decimal",
    hint: "納品額のうち、返品や不合格になった割合。これ以下なら達成とします",
  },
];

const MINUTES_FIELDS: { name: MinutesFieldName; hint: string }[] = [
  { name: "breakMinutes", hint: "休憩を打刻しなかった日に、退勤のときに差し引きます" },
  { name: "breakAfterMinutes", hint: "勤務がこの時間を超えた日だけ、休憩を差し引きます。例: 6時間なら360" },
  { name: "overtimeAfterMinutes", hint: "1日の勤務がこの時間を超えた分を、残業とします。例: 8時間なら480" },
];

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => ({ value: String(index + 1), label: `${index + 1}月` }));
const ACCOUNT_TYPE_OPTIONS = ["普通", "当座"].map((value) => ({ value, label: value }));

export function CompanySettingForm({ setting, canEdit }: { setting: CompanySettingInput; canEdit: boolean }) {
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(companySettingSchema),
    defaultValues: setting,
    disabled: !canEdit,
  });
  const { control } = form;
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(updateCompanySettingAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    form.reset(values);
    toast.success("自社情報を変更しました");
  });

  const textField = ({ name, wide, ...field }: TextFieldConfig) => (
    <TextField
      key={name}
      control={control}
      name={name}
      label={COMPANY_SETTING_LABELS[name]}
      className={wide ? "sm:col-span-2" : undefined}
      {...field}
    />
  );

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-4xl">
      <Panel>
        <div>
          <FormSection title="基本情報">{COMPANY_FIELDS.map(textField)}</FormSection>
          <FormSection title="会計・税務">
            {textField({
              name: "invoiceRegistrationNumber",
              required: true,
              hint: "「T」と13桁の半角数字。請求書に印字します",
            })}
            <SelectField
              control={control}
              name="fiscalYearStartMonth"
              label={COMPANY_SETTING_LABELS.fiscalYearStartMonth}
              required
              options={MONTH_OPTIONS}
            />
          </FormSection>
          <FormSection title="振込先口座">
            {BANK_FIELDS.map(textField)}
            <SelectField
              control={control}
              name="bankAccountType"
              label={COMPANY_SETTING_LABELS.bankAccountType}
              options={ACCOUNT_TYPE_OPTIONS}
            />
            {ACCOUNT_FIELDS.map(textField)}
          </FormSection>
          <FormSection
            title="勤務時間"
            description="勤務パターンも日ごとの予定もない社員は、この時間で勤務するものとします。パートは、決まった時間がないものとします。"
          >
            {WORK_FIELDS.map(textField)}
            {MINUTES_FIELDS.map(({ name, hint }) => (
              <NumberField
                key={name}
                control={control}
                name={name}
                label={COMPANY_SETTING_LABELS[name]}
                required
                hint={hint}
              />
            ))}
          </FormSection>
          <FormSection title="仕入先の評価">{SUPPLIER_FIELDS.map(textField)}</FormSection>
        </div>
        {canEdit && <SaveBar isDirty={isDirty} isPending={isSubmitting} errors={errors} onReset={() => form.reset()} />}
      </Panel>
    </form>
  );
}
