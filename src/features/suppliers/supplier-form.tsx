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
import { createSupplierAction, updateSupplierAction } from "@/features/suppliers/actions";
import {
  SUPPLIER_CATEGORY_LABELS,
  type SupplierFormValues,
  createSupplierSchema,
} from "@/features/suppliers/schema";
import { CODE_HINT, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { DAY_OPTIONS, PAYMENT_MONTH_OPTIONS } from "@/lib/payment-terms";
import { useSend } from "@/lib/use-send";

type SupplierFormProps = {
  /** 省略時は新規登録 */
  editing?: { id: string; version: number };
  defaultValues: SupplierFormValues;
};

export function SupplierForm({ editing, defaultValues }: SupplierFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    // サーバー側でも同じ検証を行うため、変換前の入力値をそのまま送る
    resolver: zodResolver(createSupplierSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateSupplierAction, { id: editing.id, version: editing.version, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("仕入先の登録内容を変更しました");
      router.push(`/suppliers/${editing.id}`);
      return;
    }
    const result = await send(createSupplierAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`仕入先を登録しました(${result.data.code})`);
    router.push(`/suppliers/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/suppliers/${editing.id}` : "/suppliers"}
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="仕入先コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <SelectField
          control={control}
          name="category"
          label="区分"
          required
          options={optionsOf(SUPPLIER_CATEGORY_LABELS)}
        />
        <TextField control={control} name="name" label="仕入先名" required />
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
      </FormSection>

      <FormSection title="取引条件" description="仕入先への支払予定の計算に使います。">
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
        <TextField
          control={control}
          name="invoiceRegistrationNumber"
          label="インボイス登録番号"
          placeholder="T9000000000000"
          hint="免税事業者の場合は空欄にします"
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
