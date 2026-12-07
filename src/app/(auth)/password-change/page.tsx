import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/features/account/actions";
import { ChangePasswordForm } from "@/features/account/change-password-form";
import { getCurrentUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "パスワード変更" };

export default async function PasswordChangePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-xl font-bold text-primary">パスワード変更</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        {user.mustChangePassword
          ? "仮パスワードでログインしています。業務を始める前に、新しいパスワードを設定してください。"
          : "変更すると、ほかの端末ではログアウトされます。"}
      </p>
      <ChangePasswordForm />
      <div className="mt-4 text-center text-sm">
        {user.mustChangePassword ? (
          <form action={logoutAction}>
            <button type="submit" className="text-primary underline-offset-4 hover:underline">
              変更せずにログアウトする
            </button>
          </form>
        ) : (
          <Link href="/" className="text-primary underline-offset-4 hover:underline">
            変更せずにホームへ戻る
          </Link>
        )}
      </div>
    </div>
  );
}
