"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateCompanySettingAction } from "@/features/settings/actions";
import {
  COMPANY_SETTING_LABELS,
  type CompanySettingInput,
  companySettingSchema,
} from "@/features/settings/schema";
import { applyActionErrors } from "@/lib/form-errors";

type MinutesFieldName = "breakMinutes" | "breakAfterMinutes" | "overtimeAfterMinutes";
type TextFieldName = Exclude<keyof CompanySettingInput, "fiscalYearStartMonth" | "bankAccountType" | MinutesFieldName>;

type TextFieldConfig = { name: TextFieldName; required?: boolean; hint?: string; wide?: boolean; type?: "time" };

const COMPANY_FIELDS: TextFieldConfig[] = [
  { name: "name", required: true },
  { name: "nameKana" },
  { name: "representative" },
  { name: "postalCode", required: true, hint: "例: 123-4567" },
  { name: "address", required: true, wide: true },
  { name: "phone", required: true },
  { name: "fax" },
  { name: "email" },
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
  { name: "supplierOnTimeTarget", required: true, hint: "納期までに届いた明細の割合。これ以上なら達成とします" },
  { name: "supplierDefectLimit", required: true, hint: "納品額のうち、返品や不合格になった割合。これ以下なら達成とします" },
];

const MINUTES_FIELDS: { name: MinutesFieldName; hint: string }[] = [
  { name: "breakMinutes", hint: "休憩を打刻しなかった日に、退勤のときに差し引きます" },
  { name: "breakAfterMinutes", hint: "勤務がこの時間を超えた日だけ、休憩を差し引きます。例: 6時間なら360" },
  { name: "overtimeAfterMinutes", hint: "1日の勤務がこの時間を超えた分を、残業とします。例: 8時間なら480" },
];

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

export function CompanySettingForm({
  setting,
  canEdit,
}: {
  setting: CompanySettingInput;
  canEdit: boolean;
}) {
  const form = useForm({
    resolver: zodResolver(companySettingSchema),
    defaultValues: setting,
    disabled: !canEdit,
  });
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await updateCompanySettingAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    form.reset(values);
    toast.success("自社情報を変更しました");
  });

  const textField = ({ name, required, hint, wide, type }: TextFieldConfig) => (
    <FormField
      key={name}
      id={name}
      label={COMPANY_SETTING_LABELS[name]}
      required={required}
      hint={hint}
      error={errors[name]?.message}
      className={wide ? "sm:col-span-2" : undefined}
    >
      <Input type={type} {...fieldAria(name, errors[name]?.message, hint)} {...form.register(name)} />
    </FormField>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-4xl rounded-lg border bg-card">
      <Section title="基本情報">{COMPANY_FIELDS.map(textField)}</Section>
      <Section title="会計・税務">
        {textField({
          name: "invoiceRegistrationNumber",
          required: true,
          hint: "「T」と13桁の半角数字。請求書に印字します",
        })}
        <FormField id="fiscalYearStartMonth" label={COMPANY_SETTING_LABELS.fiscalYearStartMonth} required>
          <Controller
            control={form.control}
            name="fiscalYearStartMonth"
            render={({ field }) => (
              <Select
                value={String(field.value)}
                onValueChange={(value) => field.onChange(Number(value))}
                disabled={!canEdit}
              >
                <SelectTrigger id="fiscalYearStartMonth" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((month) => (
                    <SelectItem key={month} value={String(month)}>
                      {month}月
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
      </Section>
      <Section title="振込先口座">
        {BANK_FIELDS.map(textField)}
        <FormField id="bankAccountType" label={COMPANY_SETTING_LABELS.bankAccountType}>
          <Controller
            control={form.control}
            name="bankAccountType"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                <SelectTrigger id="bankAccountType" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="普通">普通</SelectItem>
                  <SelectItem value="当座">当座</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        {ACCOUNT_FIELDS.map(textField)}
      </Section>
      <Section
        title="勤務時間"
        description="勤務パターンも日ごとの予定もない社員は、この時間で勤務するものとします。パートは、決まった時間がないものとします。"
      >
        {WORK_FIELDS.map(textField)}
        {MINUTES_FIELDS.map(({ name, hint }) => (
          <FormField
            key={name}
            id={name}
            label={COMPANY_SETTING_LABELS[name]}
            required
            hint={hint}
            error={errors[name]?.message}
          >
            <Input
              type="number"
              min={0}
              {...fieldAria(name, errors[name]?.message, hint)}
              {...form.register(name, { valueAsNumber: true })}
            />
          </FormField>
        ))}
      </Section>
      <Section title="仕入先の評価">{SUPPLIER_FIELDS.map(textField)}</Section>
      {canEdit && (
        <div className="flex justify-end gap-2 bg-muted/40 px-6 py-3">
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || isSubmitting}
            onClick={() => form.reset()}
          >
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

function Section({ title, description, children }: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b p-6">
      <h2 className={description ? "font-bold" : "mb-4 font-bold"}>{title}</h2>
      {description && <p className="mt-1 mb-4 text-sm text-muted-foreground">{description}</p>}
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}
