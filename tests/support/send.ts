import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import type { ActionResult } from "@/lib/action-result";
import type { CurrentUser } from "@/server/auth/session";
import type { contextFor } from "./actors";

/**
 * 画面と同じ入口(サーバーアクション)から、ロールの権限のまま業務を行う。
 * ログインの確認だけを置き換え、権限、入力の検証、二重送信の防止、業務処理、監査ログは、本物を通す。
 * アクションは、このファイルを読み込んだあとに await import で読み込むこと。
 */
const session = vi.hoisted(() => ({ storage: null as AsyncLocalStorage<CurrentUser> | null }));
session.storage = new AsyncLocalStorage();

vi.mock("@/server/auth/session", () => ({
  getCurrentUser: async () => session.storage?.getStore() ?? null,
  getRequestOrigin: async () => ({ ipAddress: null, userAgent: null }),
}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));

export type Person = Awaited<ReturnType<typeof contextFor>>;
type Action<Input, Result> = (input: Input, key?: string) => Promise<ActionResult<Result>>;

const userOf = ({ actor }: Person): CurrentUser => ({
  ...actor,
  email: "workflow@arctech.example",
  employeeId: null,
  roleNames: [],
  mustChangePassword: false,
});

/** ログインした状態で処理を行う。ほかの人の処理と同時に行ってもよい */
export const signedIn = <T>(person: Person, run: () => Promise<T>) => signedInAs(person, {}, run);

/** 仮パスワードのままなど、利用者の一部の項目を変えて処理を行う */
export const signedInAs = <T>(person: Person, changes: Partial<CurrentUser>, run: () => Promise<T>) =>
  session.storage!.run({ ...userOf(person), ...changes }, run);

export const submit = <Input, Result>(person: Person, action: Action<Input, Result>, input: Input, key: string = randomUUID()) =>
  signedIn(person, () => action(input, key));

/** 業務を行い、結果を返す。断られたときは、その理由でテストを失敗させる */
export async function send<Input, Result>(person: Person, action: Action<Input, Result>, input: Input): Promise<Result> {
  const result = await submit(person, action, input);
  if (!result.ok) throw new Error(`${result.error} ${JSON.stringify(result.fieldErrors ?? {})}`);
  return result.data;
}

/** 業務が断られることと、その理由を確かめる。項目の下に表示する理由は、項目名を渡して確かめる */
export async function refused<Input, Result>(
  person: Person,
  action: Action<Input, Result>,
  input: Input,
  reason: string,
  field?: string,
) {
  const result = await submit(person, action, input);
  if (result.ok) throw new Error("断られるはずの操作が、登録されました");
  expect(field ? result.fieldErrors?.[field] : result.error).toContain(reason);
}

/** 同じ操作を同時に行う。成功した結果と、断られた理由に分ける */
export async function race<Result>(...attempts: Promise<ActionResult<Result>>[]) {
  const results = await Promise.all(attempts);
  return {
    done: results.flatMap((row) => (row.ok ? [row.data] : [])),
    reasons: results.flatMap((row) => (row.ok ? [] : [row.error])),
  };
}
