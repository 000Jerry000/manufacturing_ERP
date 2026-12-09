import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { demoLoginAccounts } from "@/features/account/demo-login";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { newPasswordSchema } from "@/lib/password-policy";
import { ROLE_DEFAULTS } from "@/lib/permissions";
import { DEMO_PASSWORDS } from "../../prisma/seed/demo-credentials";

describe("デモアカウント", () => {
  test("README の表が、実際のロール、ログイン ID、パスワードと一致する", () => {
    const readme = readFileSync(path.resolve(import.meta.dirname, "../../README.md"), "utf8");
    const rows = [...readme.matchAll(/^\| (\S+) \| `(\S+@arctech\.example)` \| `(\S+)` \|/gm)].map((row) => row.slice(1));
    expect(rows).toEqual(
      DEMO_ACCOUNTS.map(({ email, roleCodes }) => [ROLE_DEFAULTS[roleCodes[0]].name, email, DEMO_PASSWORDS[email]]),
    );
  });

  test("ログイン画面で選ぶと入るパスワードは、DEMO_USER_PASSWORD があればその値、なければ README の値", () => {
    expect(demoLoginAccounts(false, null)).toEqual([]);
    expect(demoLoginAccounts(false, "Shared-Password-1")).toEqual([]);
    expect(demoLoginAccounts(true, "Shared-Password-1").map((a) => a.password)).toEqual(
      DEMO_ACCOUNTS.map(() => "Shared-Password-1"),
    );
    expect(demoLoginAccounts(true, null).map((a) => [a.email, a.password])).toEqual(
      DEMO_ACCOUNTS.map(({ email }) => [email, DEMO_PASSWORDS[email]]),
    );
  });

  test("パスワードは、利用者ごとに違い、画面で設定するときと同じ決まりを満たす", () => {
    const passwords = Object.values(DEMO_PASSWORDS);
    expect(new Set(passwords).size).toBe(DEMO_ACCOUNTS.length);
    expect(passwords.every((password) => newPasswordSchema.safeParse(password).success)).toBe(true);
  });
});
