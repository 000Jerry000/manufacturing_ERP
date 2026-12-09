"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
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

const loginSchema = z.object({
  email: z.string().trim().pipe(z.email("メールアドレスの形式で入力してください")),
  password: z.string().min(1, "パスワードを入力してください"),
});

function errorMessage(status: number): string {
  if (status === 401) return "ログインIDまたはパスワードが正しくありません。";
  if (status === 403) return "このアカウントは利用できません。システム管理者にお問い合わせください。";
  if (status === 429) return "ログインの試行回数が多すぎます。5分ほど待ってから再度お試しください。";
  return "ログインできませんでした。時間をおいて再度お試しください。";
}

export function LoginForm({
  demoAccounts,
  demoPassword,
}: {
  demoAccounts: { email: string; label: string }[];
  /** デモアカウントを選んだときに入れるパスワード。null なら入れず、利用者が入力する */
  demoPassword: string | null;
}) {
  const [error, setError] = useState<string | null>(null);
  const {
    control,
    register,
    handleSubmit,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const email = useWatch({ control, name: "email" });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (!response.ok) {
        setError(errorMessage(response.status));
        return;
      }
    } catch {
      setError("サーバーに接続できません。通信状況を確認してください。");
      return;
    }
    // 前の利用者の画面キャッシュを残さないよう、ページ全体を読み込み直す
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
    await new Promise(() => {});
  });

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-4 rounded-lg border bg-card p-6 shadow-panel"
    >
      {demoAccounts.length > 0 && (
        <FormField id="demo-account" label="デモアカウント">
          <Select
            value={demoAccounts.some((a) => a.email === email) ? email : ""}
            onValueChange={(selected) => {
              // ログインIDの欄は register で登録しているため、setValue で入れないと画面の欄に表示されない
              setValue("email", selected, { shouldDirty: true, shouldValidate: true });
              if (demoPassword) setValue("password", demoPassword, { shouldDirty: true, shouldValidate: true });
              setTimeout(() => setFocus("password"), 0);
            }}
          >
            <SelectTrigger id="demo-account" className="w-full">
              <SelectValue
                placeholder={demoPassword ? "選択するとログインIDとパスワードが入ります" : "選択するとログインIDに反映されます"}
              />
            </SelectTrigger>
            <SelectContent>
              {demoAccounts.map((account) => (
                <SelectItem key={account.email} value={account.email}>
                  {account.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}
      <FormField id="email" label="ログインID(メールアドレス)" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="username"
          {...fieldAria("email", errors.email?.message)}
          {...register("email")}
        />
      </FormField>
      <FormField id="password" label="パスワード" error={errors.password?.message}>
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldAria("password", errors.password?.message)}
          {...register("password")}
        />
      </FormField>
      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-surface px-3 py-2 text-[13px] leading-5 text-danger"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="animate-spin" />}
        ログイン
      </Button>
    </form>
  );
}
