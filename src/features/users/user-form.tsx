"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, LookupField, TextField } from "@/components/common/form-controls";
import { RequiredMark } from "@/components/common/form-field";
import { Checkbox } from "@/components/ui/checkbox";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createUserAction, updateUserAction } from "@/features/users/actions";
import { type UserFormValues, userInputSchema } from "@/features/users/schema";
import { TemporaryPasswordDialog } from "@/features/users/temporary-password-dialog";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type UserFormProps = {
  /** 省略時は新規登録 */
  userId?: string;
  defaultValues: UserFormValues;
  employee: LookupOption | null;
  roles: { code: string; name: string; description: string }[];
};

export function UserForm({ userId, defaultValues, employee, roles }: UserFormProps) {
  const router = useRouter();
  const send = useSend();
  const [issued, setIssued] = useState<{ id: string; password: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(userInputSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    if (userId) {
      const result = await send(updateUserAction, { userId, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("利用者の登録内容を変更しました");
      router.push(`/users/${userId}`);
      return;
    }
    const result = await send(createUserAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    if (result.data.temporaryPassword) {
      setIssued({ id: result.data.id, password: result.data.temporaryPassword });
    }
  });

  return (
    <>
      <EntityForm
        onSubmit={onSubmit}
        state={form.formState}
        submitLabel={userId ? "変更を保存" : "登録する"}
        cancelHref={userId ? `/users/${userId}` : "/users"}
      >
        <FormSection title="利用者">
          <TextField control={form.control} name="name" label="氏名" required placeholder="例: 山田 太郎" />
          <TextField control={form.control} name="nameKana" label="フリガナ" required placeholder="例: ヤマダ タロウ" />
          <TextField control={form.control} name="email" label="ログインID(メールアドレス)" required type="email" />
          <LookupField
            control={form.control}
            name="employeeId"
            label="社員"
            hint="退職処理を行うと、このアカウントも利用停止になります"
            initialOption={employee}
            load={(query) => lookupEmployeesAction({ query })}
          />

          <Controller
            control={form.control}
            name="roleCodes"
            render={({ field }) => (
              <fieldset
                className="sm:col-span-2"
                aria-describedby={errors.roleCodes ? "roleCodes-error" : undefined}
              >
                <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
                  ロール
                  <RequiredMark />
                  <span className="text-xs font-normal text-muted-foreground">
                    兼務の場合は複数選択できます
                  </span>
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {roles.map((role) => (
                    <label
                      key={role.code}
                      className="flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm hover:bg-muted/60 has-data-[state=checked]:border-ring has-data-[state=checked]:bg-accent/60"
                    >
                      <Checkbox
                        className="mt-0.5"
                        checked={field.value.includes(role.code)}
                        onCheckedChange={(checked) =>
                          field.onChange(
                            checked
                              ? [...field.value, role.code]
                              : field.value.filter((code) => code !== role.code),
                          )
                        }
                      />
                      <span>
                        <span className="block font-medium">{role.name}</span>
                        <span className="block text-xs text-muted-foreground">{role.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {errors.roleCodes && (
                  <p id="roleCodes-error" role="alert" className="mt-1.5 text-xs text-destructive">
                    {errors.roleCodes.message}
                  </p>
                )}
              </fieldset>
            )}
          />
        </FormSection>
      </EntityForm>
      <TemporaryPasswordDialog
        password={issued?.password ?? null}
        title="利用者を登録しました"
        onClose={() => issued && router.push(`/users/${issued.id}`)}
      />
    </>
  );
}
