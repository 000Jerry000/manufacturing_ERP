import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { demoLoginAccounts } from "@/features/account/demo-login";
import { LoginForm } from "@/features/account/login-form";
import { getCurrentUser } from "@/server/auth/session";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "ログイン" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");

  const demoAccounts = demoLoginAccounts(env.SHOW_DEMO_ACCOUNTS, env.DEMO_USER_PASSWORD);

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-xl font-bold">ログイン</h1>
      <p className="mt-1 mb-5 text-[13px] text-muted-foreground">ログインIDとパスワードを入力してください。</p>
      <LoginForm demoAccounts={demoAccounts} />
    </div>
  );
}
