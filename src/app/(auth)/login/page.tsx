import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/features/account/login-form";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { ROLE_DEFAULTS } from "@/lib/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "ログイン" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");

  const demoAccounts = env.SHOW_DEMO_ACCOUNTS
    ? DEMO_ACCOUNTS.map(({ email, name, roleCodes }) => ({
        email,
        label: `${ROLE_DEFAULTS[roleCodes[0]].name}(${name})`,
      }))
    : [];

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-xl font-bold text-primary">Manufacturing ERP Pro</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        ログインIDとパスワードを入力してください。
      </p>
      <LoginForm demoAccounts={demoAccounts} />
    </div>
  );
}
