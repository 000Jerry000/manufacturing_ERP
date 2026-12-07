"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { LookupField } from "@/components/common/form-controls";
import { FormField, RequiredMark, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createUserAction, updateUserAction } from "@/features/users/actions";
import { type UserFormValues, userInputSchema } from "@/features/users/schema";
import { TemporaryPasswordDialog } from "@/features/users/temporary-password-dialog";
import type { RoleCode } from "@/generated/prisma/enums";
import { applyActionErrors } from "@/lib/form-errors";

type UserFormProps = {
  /** 省略時は新規登録 */
  userId?: string;
  defaultValues: UserFormValues;
  employee: LookupOption | null;
  roles: { code: RoleCode; name: string; description: string }[];
};

export function UserForm({ userId, defaultValues, employee, roles }: UserFormProps) {
  const router = useRouter();
  const [issued, setIssued] = useState<{ id: string; password: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(userInputSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    if (userId) {
      const result = await updateUserAction({ userId, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("利用者の登録内容を変更しました");
      router.push(`/users/${userId}`);
      return;
    }
    const result = await createUserAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    if (result.data.temporaryPassword) {
      setIssued({ id: result.data.id, password: result.data.temporaryPassword });
    }
  });

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="max-w-3xl rounded-lg border bg-card">
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <FormField id="name" label="氏名" required error={errors.name?.message}>
            <Input
              placeholder="例: 山田 太郎"
              {...fieldAria("name", errors.name?.message)}
              {...form.register("name")}
            />
          </FormField>
          <FormField id="nameKana" label="フリガナ" required error={errors.nameKana?.message}>
            <Input
              placeholder="例: ヤマダ タロウ"
              {...fieldAria("nameKana", errors.nameKana?.message)}
              {...form.register("nameKana")}
            />
          </FormField>
          <FormField
            id="email"
            label="ログインID(メールアドレス)"
            required
            error={errors.email?.message}
          >
            <Input
              type="email"
              autoComplete="off"
              {...fieldAria("email", errors.email?.message)}
              {...form.register("email")}
            />
          </FormField>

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
        </div>
        <div className="flex justify-end gap-2 border-t bg-muted/40 px-6 py-3">
          <Button variant="outline" asChild>
            <Link href={userId ? `/users/${userId}` : "/users"}>キャンセル</Link>
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {userId ? "変更を保存" : "登録する"}
          </Button>
        </div>
      </form>
      <TemporaryPasswordDialog
        password={issued?.password ?? null}
        title="利用者を登録しました"
        onClose={() => issued && router.push(`/users/${issued.id}`)}
      />
    </>
  );
}
