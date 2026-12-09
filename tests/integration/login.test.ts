import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { changeOwnPassword } from "@/features/account/service";
import { createUser, resetPassword } from "@/features/users/service";
import { ATTEMPT_WINDOW_MINUTES, MAX_ATTEMPTS } from "@/server/auth/attempts";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";

vi.mock("@/server/auth/session", () => ({
  getRequestOrigin: async () => ({ ipAddress: "192.0.2.1", userAgent: "vitest" }),
}));
const { POST } = await import("@/app/api/auth/[...all]/route");

const PASSWORD = "Correct-Horse-2026";
const ORIGIN = new URL(process.env.BETTER_AUTH_URL!).origin;
let email: string;
let userId: string;
let sequence = 0;

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        // 接続元を毎回変えて、接続元ごとの回数制限にかからないようにする
        "x-forwarded-for": `198.51.100.${(sequence++ % 250) + 1}`,
        ...headers,
      },
      body,
    }),
  );
const login = async (password: string, loginId = email) =>
  (await post(JSON.stringify({ email: loginId, password }))).status;
const failures = () => db.auditLog.findMany({ where: { action: "LOGIN_FAILED", entityLabel: email }, orderBy: { occurredAt: "asc" } });

beforeEach(async () => {
  email = `login-${Date.now()}-${sequence++}@arctech.example`;
  ({ id: userId } = await createUser(
    SYSTEM_CONTEXT,
    { name: "認証 太郎", nameKana: "ニンショウ タロウ", email, employeeId: null, roleCodes: ["SALES"] },
    { password: PASSWORD },
  ));
});
afterAll(() => db.$disconnect());

describe("ログインの試行回数", () => {
  it("接続元を変えて同時に送っても、アカウントごとの上限までしか照合しない", async () => {
    const results = await Promise.all(Array.from({ length: 30 }, (_, index) => login(`wrong-${index}`)));
    expect(results.filter((status) => status === 401)).toHaveLength(MAX_ATTEMPTS);
    expect(results.filter((status) => status === 429)).toHaveLength(30 - MAX_ATTEMPTS);
    // 正しいパスワードでも、止まっている間は入れない。大文字で送っても同じアカウントとして数える
    expect(await login(PASSWORD)).toBe(429);
    expect(await login(PASSWORD, email.toUpperCase())).toBe(429);
    // 間違いの回数分と、止めたことの 1 件だけを記録する
    const logs = await failures();
    expect(logs).toHaveLength(MAX_ATTEMPTS + 1);
    expect(logs.filter((log) => log.summary.includes("一時的に止めました"))).toHaveLength(1);
    expect(logs.every((log) => log.entityId === userId)).toBe(true);
  });

  it("時間がたつか、仮パスワードを発行すると、また入れる", async () => {
    for (let index = 0; index <= MAX_ATTEMPTS; index++) await login("wrong");
    await db.rateLimit.update({
      where: { key: `password:${email}` },
      data: { lastRequest: Date.now() - ATTEMPT_WINDOW_MINUTES * 60_000 - 1000 },
    });
    expect(await login(PASSWORD)).toBe(200);

    for (let index = 0; index <= MAX_ATTEMPTS; index++) await login("wrong");
    const { temporaryPassword } = await resetPassword(SYSTEM_CONTEXT, userId);
    expect(await login(temporaryPassword)).toBe(200);
  });

  it("正しく入れば数え直す", async () => {
    for (let round = 0; round < 3; round++) {
      for (let index = 1; index < MAX_ATTEMPTS; index++) expect(await login("wrong")).toBe(401);
      expect(await login(PASSWORD)).toBe(200);
    }
  });

  it("登録のないログイン ID も、同じ結果になる", async () => {
    const unknown = `nobody-${Date.now()}@arctech.example`;
    const results: number[] = [];
    for (let index = 0; index <= MAX_ATTEMPTS; index++) results.push(await login("wrong", unknown));
    expect(results).toEqual([...Array<number>(MAX_ATTEMPTS).fill(401), 429]);
  });

  it("別の形式で送っても、数えたログイン ID だけを照合する", async () => {
    const other = `decoy-${Date.now()}@arctech.example`;
    const form = `{"email":"${other}","password":"x","z":"&email=${encodeURIComponent(email)}&password=${PASSWORD}&"}`;
    expect((await post(form, { "content-type": "application/x-www-form-urlencoded" })).status).toBe(401);
    for (const body of ["", "null", "[]", "{", '{"email":1,"password":"x"}', `{"email":"${email}"}`, '{"email":"not-mail","password":"x"}']) {
      expect((await post(body)).status, body).toBe(400);
    }
    expect((await post(`email=${email}&password=${PASSWORD}`, { "content-type": "application/x-www-form-urlencoded" })).status).toBe(400);
  });
});

it("パスワード変更の「現在のパスワード」も、続けて間違えると止まる", async () => {
  const context = { actor: { id: userId, name: "認証 太郎", isAdmin: false, permissions: new Set<never>() }, ipAddress: null, userAgent: null };
  const change = (currentPassword: string) => changeOwnPassword(context, { currentPassword, newPassword: "Another-Horse-2026" }, null);
  for (let index = 0; index < MAX_ATTEMPTS; index++) await expect(change("wrong")).rejects.toThrow("正しくありません");
  await expect(change(PASSWORD)).rejects.toThrow("間違いが続きました");
  expect(await login(PASSWORD), "ログインの回数とは別に数える").toBe(200);
});
