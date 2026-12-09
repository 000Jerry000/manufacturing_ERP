import { globSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/action-result";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import type { CurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { signedIn, signedInAs } from "../support/send";

/**
 * 画面のボタンが呼ぶ、すべてのサーバーアクション。
 * 画面を通らずに直接呼ばれても、権限のない人と、でたらめな内容を断ることを、1 つも漏らさずに確かめる。
 */
type Action = (input: unknown, key?: string) => Promise<ActionResult<unknown>>;

const admin = await contextFor("admin");
/** ログアウトは入力がなく、自分のセッションだけを終える */
const EXCLUDED = ["logoutAction"];

const actions: [name: string, action: Action][] = [];
for (const file of globSync("src/features/**/actions.ts").toSorted()) {
  const exported = (await import(/* @vite-ignore */ path.resolve(file))) as Record<string, Action>;
  for (const [name, action] of Object.entries(exported)) if (!EXCLUDED.includes(name)) actions.push([name, action]);
}

afterAll(() => db.$disconnect());

const NO_PERMISSION = "この操作を行う権限がありません。";
const stranger = { ...admin, actor: { ...admin.actor, isAdmin: false, permissions: new Set<Permission>() } };
const withOnly = (permission: Permission) => ({ ...stranger, actor: { ...stranger.actor, permissions: new Set([permission]) } });
const errorOf = (result: ActionResult<unknown>) => (result.ok ? "(登録された)" : result.error);

/** 自分の打刻、休暇、通知、パスワード。どの利用者も、自分の分だけを扱える */
const FOR_ALL_USERS = [
  "cancelLeaveAction",
  "changePasswordAction",
  "clockInAction",
  "clockOutAction",
  "endBreakAction",
  "getNotificationSummaryAction",
  "markNotificationsReadAction",
  "requestAttendanceApprovalAction",
  "requestCorrectionAction",
  "requestLeaveAction",
  "saveNotificationPreferencesAction",
  "searchAction",
  "startBreakAction",
  "withdrawAttendanceAction",
  "withdrawCorrectionAction",
];

/** 表の件数。どの操作でも、断ったあとに何も残っていないことを確かめる */
async function rowCounts() {
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'operation_requests' ORDER BY 1`;
  const counts = await Promise.all(
    tables.map(async ({ name }) => [name, (await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "${name}"`))[0]!.n]),
  );
  return Object.fromEntries(counts) as Record<string, bigint>;
}

describe("権限", () => {
  it("ログインしていない人と、仮パスワードのままの人は、どの操作もできない", async () => {
    const before = await rowCounts();
    const temporary: Partial<CurrentUser> = { mustChangePassword: true };
    for (const [name, action] of actions) {
      expect(errorOf(await action({})), name).toContain("ログインの有効期限が切れました");
      if (name === "changePasswordAction") continue;
      expect(errorOf(await signedInAs(admin, temporary, () => action({}))), name).toBe("先にパスワードを変更してください。");
    }
    expect(await rowCounts()).toEqual(before);
  });

  it("権限が 1 つもない人は、自分の記録だけを扱える", async () => {
    const open: string[] = [];
    for (const [name, action] of actions) {
      if (errorOf(await signedIn(stranger, () => action({ broken: true }))) !== NO_PERMISSION) open.push(name);
    }
    expect(open.toSorted()).toEqual(FOR_ALL_USERS);
  });

  it("参照の権限だけでは、選択肢の検索のほかは何もできない", async () => {
    const allowed: string[] = [];
    for (const permission of ALL_PERMISSIONS.filter((name) => name.endsWith(".view"))) {
      for (const [name, action] of actions) {
        if (FOR_ALL_USERS.includes(name)) continue;
        const error = errorOf(await signedIn(withOnly(permission), () => action({ broken: true })));
        if (error !== NO_PERMISSION) allowed.push(name);
      }
    }
    expect([...new Set(allowed)].filter((name) => !name.startsWith("lookup"))).toEqual([]);
  });
});

describe("でたらめな内容", () => {
  const id = randomUUID();
  const INPUTS: [label: string, input: unknown][] = [
    ["なし", undefined],
    ["null", null],
    ["空", {}],
    ["文字列", "x"],
    ["配列", []],
    ["数値", 1],
    ["型の違う項目", { id: 1, version: "x", lines: "x", values: 1, reason: {}, targets: 1, quantity: [], amount: {} }],
    ["存在しない ID", { id, version: 1, reason: "試験" }],
    ["存在しない ID をまとめて", { targets: [{ id, version: 1 }] }],
    ["制御文字を含む文字列", { id, version: 1, reason: "\u0000", q: "\u0000", query: "\u0000" }],
    ["大きすぎる数", { id, version: 1e30, reason: "試験" }],
  ];

  it.each(INPUTS)("%s: 想定した理由で断り、処理の途中で失敗しない", async (_, input) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken: string[] = [];
    for (const [name, action] of actions) {
      const result = await signedIn(admin, () => action(input));
      if (errorOf(result).includes("処理中にエラーが発生しました")) {
        broken.push(`${name}: ${String(log.mock.lastCall?.[1]).slice(0, 200)}`);
      }
    }
    log.mockRestore();
    expect(broken).toEqual([]);
  });
});
