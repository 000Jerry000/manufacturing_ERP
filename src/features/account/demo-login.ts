import "server-only";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { ROLE_DEFAULTS } from "@/lib/permissions";
import { DEMO_PASSWORDS } from "../../../prisma/seed/demo-credentials";

export type DemoLoginAccount = { email: string; label: string; password: string };

/**
 * ログイン画面のデモアカウントの選択肢。選ぶと、ログイン ID とパスワードが入る。
 * パスワードは、DEMO_USER_PASSWORD があれば全員その値(開発用とテスト用のデータベース)、なければ README の値。
 * デモアカウントを出さない環境(本番)では空にし、パスワードをブラウザーに送らない。
 */
export function demoLoginAccounts(show: boolean, sharedPassword: string | null): DemoLoginAccount[] {
  if (!show) return [];
  return DEMO_ACCOUNTS.map(({ email, name, roleCodes }) => ({
    email,
    label: `${ROLE_DEFAULTS[roleCodes[0]].name}(${name})`,
    password: sharedPassword ?? DEMO_PASSWORDS[email],
  }));
}
