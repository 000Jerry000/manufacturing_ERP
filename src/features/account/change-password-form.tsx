"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changePasswordAction } from "@/features/account/actions";
import { changePasswordSchema } from "@/features/account/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { PASSWORD_HINT } from "@/lib/password-policy";

const CONNECTION_ERROR =
  "サーバーと通信できませんでした。変更が終わっていることもあるため、画面を開き直し、新しいパスワードでログインできるか確かめてください。";

export function ChangePasswordForm() {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmation: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    // 送信の控えにパスワードを残さないため、ほかの登録と違い、番号を付けずに送る(lib/use-send.ts)
    const result = await changePasswordAction(values).catch((error: unknown) => {
      console.error(error);
      return { ok: false as const, error: CONNECTION_ERROR };
    });
    if (!result.ok) {
      applyActionErrors(form, result);
      return;
    }
    toast.success("パスワードを変更しました");
    router.replace("/");
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4 rounded-lg border bg-card p-6 shadow-panel">
      <FormField
        id="currentPassword"
        label="現在のパスワード"
        required
        error={errors.currentPassword?.message}
      >
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldAria("currentPassword", errors.currentPassword?.message)}
          {...form.register("currentPassword")}
        />
      </FormField>
      <FormField
        id="newPassword"
        label="新しいパスワード"
        required
        hint={PASSWORD_HINT}
        error={errors.newPassword?.message}
      >
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("newPassword", errors.newPassword?.message, PASSWORD_HINT)}
          {...form.register("newPassword")}
        />
      </FormField>
      <FormField
        id="confirmation"
        label="新しいパスワード(確認)"
        required
        error={errors.confirmation?.message}
      >
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("confirmation", errors.confirmation?.message)}
          {...form.register("confirmation")}
        />
      </FormField>
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="animate-spin" />}
        パスワードを変更する
      </Button>
    </form>
  );
}
