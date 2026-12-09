"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { createCustomerAction, updateCustomerAction } from "@/features/customers/actions";
import {
  type CustomerFormValues,
  SALES_RECOGNITION_LABELS,
  TAX_ROUNDING_LABELS,
  createCustomerSchema,
} from "@/features/customers/schema";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { CODE_HINT, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { DAY_OPTIONS, PAYMENT_MONTH_OPTIONS } from "@/lib/payment-terms";
import { useSend } from "@/lib/use-send";

type CustomerFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number; salesRep: LookupOption | null };
  defaultValues: CustomerFormValues;
};

export function CustomerForm({ editing, defaultValues }: CustomerFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    // サーバー側でも同じ検証を行うため、変換前の入力値をそのまま送る
    resolver: zodResolver(createCustomerSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateCustomerAction, { id: editing.id, version: editing.version, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("得意先の登録内容を変更しました");
      router.push(`/customers/${editing.id}`);
      return;
    }
    const result = await send(createCustomerAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`得意先を登録しました(${result.data.code})`);
    router.push(`/customers/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/customers/${editing.id}` : "/customers"}
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="得意先コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <div className="hidden sm:block" />
        <TextField control={control} name="name" label="得意先名" required />
        <TextField control={control} name="nameKana" label="フリガナ" required hint="「カブシキガイシャ」は省きます" />
        <TextField control={control} name="postalCode" label="郵便番号" required placeholder="123-4567" />
        <div className="hidden sm:block" />
        <TextField control={control} name="address" label="住所" required className="sm:col-span-2" />
        <TextField control={control} name="phone" label="電話番号" required inputMode="tel" />
        <TextField control={control} name="fax" label="FAX番号" inputMode="tel" />
      </FormSection>

      <FormSection title="担当者">
        <TextField control={control} name="contactDepartment" label="先方部署" />
        <TextField control={control} name="contactName" label="先方担当者" />
        <TextField control={control} name="email" label="メールアドレス" type="email" />
        <LookupField
          control={control}
          name="salesRepId"
          label="営業担当(自社)"
          initialOption={editing?.salesRep}
          load={(query) => lookupEmployeesAction({ query })}
        />
      </FormSection>

      <FormSection title="取引条件" description="請求書の作成と売上の計上に使います。">
        <SelectField control={control} name="closingDay" label="締日" required options={DAY_OPTIONS} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            control={control}
            name="paymentMonthOffset"
            label="支払月"
            required
            options={PAYMENT_MONTH_OPTIONS}
          />
          <SelectField control={control} name="paymentDay" label="支払日" required options={DAY_OPTIONS} />
        </div>
        <SelectField
          control={control}
          name="taxRounding"
          label="消費税の端数処理"
          required
          options={optionsOf(TAX_ROUNDING_LABELS)}
        />
        <SelectField
          control={control}
          name="salesRecognition"
          label="売上計上基準"
          required
          options={optionsOf(SALES_RECOGNITION_LABELS)}
        />
        <TextField
          control={control}
          name="creditLimit"
          label="与信限度額"
          inputMode="numeric"
          suffix="円"
          hint="空欄にすると限度額なしになります"
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
