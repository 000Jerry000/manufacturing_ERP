import { hashPassword, verifyPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { changeOwnPassword } from "@/features/account/service";
import { updateRolePermissions } from "@/features/roles/service";
import type { UserInput } from "@/features/users/schema";
import { createUser, resetPassword, setUserActive, updateUser } from "@/features/users/service";
import { ROLE_DEFAULTS } from "@/lib/permissions";
import { type Actor, SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";

const ADMIN_EMAIL = "admin@arctech.example";

let sequence = 0;
const input = (overrides: Partial<UserInput> = {}): UserInput => ({
  name: "試験 太郎",
  nameKana: "シケン タロウ",
  email: `test-${Date.now()}-${sequence++}@arctech.example`,
  employeeId: null,
  roleCodes: ["SALES"],
  ...overrides,
});

async function contextOf(email: string) {
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const actor: Actor = { id: user.id, name: user.name, isAdmin: true, permissions: new Set() };
  return { actor, ipAddress: "192.0.2.1", userAgent: "vitest" };
}

async function passwordHashOf(userId: string) {
  const account = await db.account.findFirstOrThrow({ where: { userId, providerId: "credential" } });
  return account.password!;
}

/** テストで増やした管理者が、ほかのテストの「最後の管理者」判定に影響しないようにする */
beforeEach(async () => {
  await db.userRole.deleteMany({
    where: { role: { code: "ADMIN" }, user: { email: { not: ADMIN_EMAIL } } },
  });
});

afterAll(() => db.$disconnect());

describe("利用者の登録", () => {
  it("仮パスワードを発行し、監査ログに平文を残さない", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    const { id, temporaryPassword } = await createUser(context, input());

    const user = await db.user.findUniqueOrThrow({ where: { id } });
    expect(user.mustChangePassword).toBe(true);
    expect(await verifyPassword({ hash: await passwordHashOf(id), password: temporaryPassword! })).toBe(true);

    const logs = await db.auditLog.findMany({ where: { entityId: id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: "CREATE", actorId: context.actor.id, ipAddress: "192.0.2.1" });
    expect(JSON.stringify(logs)).not.toContain(temporaryPassword!);
  });

  it("同じメールアドレスは登録できず、途中までのデータも残らない", async () => {
    const before = await db.user.count();
    await expect(createUser(SYSTEM_CONTEXT, input({ email: ADMIN_EMAIL }))).rejects.toThrow(
      "このメールアドレスは既に登録されています",
    );
    expect(await db.user.count()).toBe(before);
  });
});

describe("利用者の変更", () => {
  it("ロール変更を記録し、本人に通知する", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    const values = input();
    const { id } = await createUser(context, values);
    await updateUser(context, id, { ...values, roleCodes: ["SALES", "WAREHOUSE"] });

    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "PERMISSION_CHANGE" } });
    expect(log.changes).toEqual({ ロール: { before: "営業", after: "営業、倉庫" } });
    expect(await db.notification.count({ where: { userId: id } })).toBe(1);
  });

  it("内容が同じなら監査ログを増やさない", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    const values = input();
    const { id } = await createUser(context, values);
    await updateUser(context, id, values);
    expect(await db.auditLog.count({ where: { entityId: id } })).toBe(1);
  });

  it("自分自身の管理者ロールは外せない", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    await createUser(context, input({ roleCodes: ["ADMIN"] }));
    await expect(
      updateUser(context, context.actor.id, input({ email: ADMIN_EMAIL })),
    ).rejects.toThrow("自分自身からシステム管理者ロールを外すことはできません");
  });
});

describe("管理者が 0 人になることの防止", () => {
  it("最後の管理者は利用停止にできない", async () => {
    const admin = await contextOf(ADMIN_EMAIL);
    await expect(setUserActive(SYSTEM_CONTEXT, admin.actor.id, false)).rejects.toThrow(
      "有効なシステム管理者が1人もいなくなる",
    );
  });

  it("2 人の管理者が同時に互いを利用停止にしても、1 人は残る", async () => {
    const first = await contextOf(ADMIN_EMAIL);
    const email = input().email;
    await createUser(SYSTEM_CONTEXT, input({ email, roleCodes: ["ADMIN"] }));
    const second = await contextOf(email);

    const results = await Promise.allSettled([
      setUserActive(first, second.actor.id, false),
      setUserActive(second, first.actor.id, false),
    ]);
    expect(results.map((r) => r.status).toSorted()).toEqual(["fulfilled", "rejected"]);

    await db.user.update({ where: { id: first.actor.id }, data: { isActive: true } });
  });
});

describe("利用停止とパスワード", () => {
  const addSession = (userId: string, token: string) =>
    db.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3_600_000) } });

  it("利用停止にすると、ログイン中のセッションも失効する", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    const { id } = await createUser(context, input());
    await addSession(id, `token-${id}`);
    await setUserActive(context, id, false);
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
  });

  it("仮パスワードを発行すると、以前のパスワードとセッションは無効になる", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    const { id } = await createUser(context, input(), { password: "Original-12345" });
    await addSession(id, `token-${id}`);
    const { temporaryPassword } = await resetPassword(context, id);

    const hash = await passwordHashOf(id);
    expect(await verifyPassword({ hash, password: "Original-12345" })).toBe(false);
    expect(await verifyPassword({ hash, password: temporaryPassword })).toBe(true);
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
  });

  it("本人のパスワード変更では、現在のパスワードを確認し、この端末だけログインを維持する", async () => {
    const values = input();
    const { id } = await createUser(SYSTEM_CONTEXT, values, { password: "Original-12345" });
    const context = await contextOf(values.email);
    await addSession(id, `current-${id}`);
    await addSession(id, `other-${id}`);

    await expect(
      changeOwnPassword(context, { currentPassword: "wrong", newPassword: "Changed-12345" }, `current-${id}`),
    ).rejects.toThrow("現在のパスワードが正しくありません");

    await changeOwnPassword(
      context,
      { currentPassword: "Original-12345", newPassword: "Changed-12345" },
      `current-${id}`,
    );
    expect(await verifyPassword({ hash: await passwordHashOf(id), password: "Changed-12345" })).toBe(true);
    const sessions = await db.session.findMany({ where: { userId: id } });
    expect(sessions.map((s) => s.token)).toEqual([`current-${id}`]);
  });

  it("ハッシュ値は毎回異なる(ソルト付き)", async () => {
    expect(await hashPassword("Same-12345")).not.toBe(await hashPassword("Same-12345"));
  });
});

describe("ロールの権限変更", () => {
  it("参照権限を補って保存し、差分を記録する", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    await updateRolePermissions(context, "HR", ["employees.edit"]);
    const role = await db.role.findUniqueOrThrow({ where: { code: "HR" }, include: { permissions: true } });
    expect(role.permissions.map((p) => p.permission).toSorted()).toEqual(["employees.edit", "employees.view"]);

    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: role.id } });
    expect(log.changes).toMatchObject({ "勤怠(承認)": { before: "あり", after: "なし" } });
    // ほかのテストも人事・総務として操作するため、元に戻す
    await updateRolePermissions(context, "HR", [...ROLE_DEFAULTS.HR.permissions]);
  });

  it("管理者専用の権限と、システム管理者ロール自体は変更できない", async () => {
    const context = await contextOf(ADMIN_EMAIL);
    await expect(updateRolePermissions(context, "SALES", ["users.edit"])).rejects.toThrow("付与できません");
    await expect(updateRolePermissions(context, "ADMIN", [])).rejects.toThrow("変更できません");
  });
});

describe("DB の制約", () => {
  it("監査ログは更新も削除もできない", async () => {
    const log = await db.auditLog.findFirstOrThrow();
    await expect(db.auditLog.update({ where: { id: log.id }, data: { summary: "改ざん" } })).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: log.id } })).rejects.toThrow();
    expect(await db.auditLog.findUnique({ where: { id: log.id } })).toEqual(log);
  });

  it("自社情報は 1 行しか登録できない", async () => {
    const setting = await db.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    await expect(db.companySetting.create({ data: { ...setting, id: 2 } })).rejects.toThrow();
  });
});
