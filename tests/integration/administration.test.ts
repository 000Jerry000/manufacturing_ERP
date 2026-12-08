import { afterAll, describe, expect, it } from "vitest";
import { listAuditLogs } from "@/features/audit-logs/queries";
import { auditLogListSchema } from "@/features/audit-logs/schema";
import { listMaterialCategoryUsage, listProductCategoryUsage } from "@/features/categories/queries";
import { createCategorySchema } from "@/features/categories/schema";
import { materialCategories, productCategories } from "@/features/categories/service";
import { listDepartmentUsage } from "@/features/departments/queries";
import { listDepartments, saveDepartments } from "@/features/departments/service";
import { MASTER_GROUPS, loadMasterOverview } from "@/features/masters/overview";
import { notificationListSchema, policiesSchema } from "@/features/notifications/schema";
import {
  getNotificationPolicies,
  getNotificationPreferences,
  listNotifications,
  markNotificationsRead,
  notify,
  saveNotificationPolicies,
  saveNotificationPreferences,
} from "@/features/notifications/service";
import { createRoleSchema } from "@/features/roles/schema";
import { createRole, deleteRole, listRoles, updateRole, updateRolePermissions } from "@/features/roles/service";
import { systemSettingSchema } from "@/features/settings/system-schema";
import { getSystemSetting, updateSystemSetting } from "@/features/settings/service";
import { createUser, updateUser } from "@/features/users/service";
import type { NotificationCategory } from "@/generated/prisma/enums";
import { resolvePermissions } from "@/lib/permissions";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { today } from "../support/flows";

afterAll(() => db.$disconnect());

const admin = await contextFor("admin");
const sales = await contextFor("sales");

let sequence = 0;
const roleInput = (overrides: Record<string, string> = {}) => {
  sequence += 1;
  return createRoleSchema.parse({
    code: `test_${sequence}`,
    name: `試験ロール${sequence}`,
    description: "",
    sortOrder: "900",
    copyFrom: "-",
    ...overrides,
  });
};
const roleOf = async (id: string) => (await listRoles()).find((row) => row.id === id)!;
const logsOf = (entityId: string) => db.auditLog.findMany({ where: { entityId }, orderBy: { occurredAt: "asc" } });

const newUser = (roleCodes: string[]) => {
  sequence += 1;
  return createUser(admin, {
    name: "試験 花子",
    nameKana: "シケン ハナコ",
    email: `admin-test-${Date.now()}-${sequence}@arctech.example`,
    employeeId: null,
    roleCodes,
  });
};
const permissionsOf = async (userId: string) => {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { roles: { include: { role: { include: { permissions: true } } } } },
  });
  return resolvePermissions(user.roles.map(({ role }) => role)).permissions;
};

describe("ロール", () => {
  it("ほかのロールの権限を写して作り、割り当てた利用者に効く", async () => {
    const { id, code } = await createRole(admin, roleInput({ copyFrom: "WAREHOUSE" }));
    expect(code).toMatch(/^TEST_\d+$/);
    const source = (await listRoles()).find((row) => row.code === "WAREHOUSE")!;
    expect((await roleOf(id)).permissions.toSorted()).toEqual(source.permissions.toSorted());

    const user = await newUser([code]);
    expect([...(await permissionsOf(user.id))].toSorted()).toEqual(source.permissions.toSorted());
    // 承認だけを選んでも、参照の権限を補う。外した権限は、すぐに使えなくなる
    await updateRolePermissions(admin, code, ["purchaseOrders.approve"]);
    expect([...(await permissionsOf(user.id))].toSorted()).toEqual(["purchaseOrders.approve", "purchaseOrders.view"]);

    const [created, changed] = await logsOf(id);
    expect(created).toMatchObject({ action: "CREATE", actorId: admin.actor.id });
    expect(changed!.action).toBe("PERMISSION_CHANGE");
    expect(Object.values(changed!.changes as object)).toContainEqual({ before: "あり", after: "なし" });
  });

  it("コードと名前は重複できず、ほかの人が先に変更していたら保存しない", async () => {
    const first = roleInput();
    const { id } = await createRole(admin, first);
    await expect(createRole(admin, roleInput({ code: first.code }))).rejects.toMatchObject({
      fieldErrors: { code: expect.any(String) },
    });
    await expect(createRole(admin, roleInput({ name: first.name }))).rejects.toMatchObject({
      fieldErrors: { name: expect.any(String) },
    });
    await updateRole(admin, id, 1, { name: `${first.name}(改)`, description: "受付を担当", sortOrder: 901 });
    await expect(updateRole(admin, id, 1, { name: "古い画面", description: "", sortOrder: 1 })).rejects.toThrow(
      "ほかの利用者",
    );
    expect((await logsOf(id)).at(-1)!.changes).toEqual({
      ロール名: { before: first.name, after: `${first.name}(改)` },
      説明: { before: "", after: "受付を担当" },
      表示順: { before: "900", after: "901" },
    });
  });

  it("初めから用意したロールと、割り当て中のロールは削除できない", async () => {
    const system = (await listRoles()).find((row) => row.code === "SALES")!;
    await expect(deleteRole(admin, system.id)).rejects.toThrow("はじめから用意している");

    const { id, code } = await createRole(admin, roleInput({ copyFrom: "ACCOUNTING" }));
    const user = await newUser([code]);
    await expect(deleteRole(admin, id)).rejects.toThrow("割り当てた利用者が1名");
    const { email, name, nameKana } = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    await updateUser(admin, user.id, { email, name, nameKana, employeeId: null, roleCodes: ["SALES"] });
    await deleteRole(admin, id);
    expect(await roleOf(id)).toBeUndefined();
    // 削除したロールの内容と権限は、記録から確認できる
    const log = (await logsOf(id)).at(-1)!;
    expect(log.action).toBe("DELETE");
    expect(log.changes).toMatchObject({ コード: { before: code, after: "" } });
    expect(Object.values(log.changes as object)).toContainEqual({ before: "あり", after: "なし" });
  });

  it("システム管理者のロールと、管理者だけの権限は変えられない", async () => {
    await expect(updateRolePermissions(admin, "ADMIN", [])).rejects.toThrow("変更できません");
    const { code } = await createRole(admin, roleInput());
    await expect(updateRolePermissions(admin, code, ["users.edit"])).rejects.toThrow("付与できません");
    await expect(updateRolePermissions(admin, "MISSING", [])).rejects.toThrow("見つかりません");
  });
});

describe("通知の設定", () => {
  const policiesWith = async (category: NotificationCategory, change: { isEnabled: boolean; isRequired: boolean }) =>
    policiesSchema.parse({
      policies: (await getNotificationPolicies()).map((row) => (row.category === category ? { category, ...change } : row)),
    });
  const send = async (category: NotificationCategory, title: string) => {
    await notify(db, admin, [sales.actor.id], { category, title });
    return db.notification.count({ where: { userId: sales.actor.id, title } });
  };

  it("会社で止めた種類は届かず、必須の種類は自分で止められない", async () => {
    const original = { policies: await getNotificationPolicies() };
    try {
      await saveNotificationPolicies(admin, await policiesWith("SALES", { isEnabled: false, isRequired: false }));
      expect(await send("SALES", "会社で停止")).toBe(0);
      expect((await getNotificationPreferences(sales.actor.id)).find((row) => row.category === "SALES")).toEqual({
        category: "SALES",
        isEnabled: false,
        locked: "STOPPED",
      });

      await saveNotificationPolicies(admin, await policiesWith("SALES", { isEnabled: true, isRequired: false }));
      const preference = (isEnabled: boolean) => ({ preferences: [{ category: "SALES" as const, isEnabled }] });
      await saveNotificationPreferences(sales, preference(false));
      expect(await send("SALES", "自分で停止")).toBe(0);

      // 自分で止めていても、あとから会社が必須にすれば届く
      await saveNotificationPolicies(admin, await policiesWith("SALES", { isEnabled: true, isRequired: true }));
      expect(await send("SALES", "会社で必須")).toBe(1);
      await expect(saveNotificationPreferences(sales, preference(true))).rejects.toThrow("会社の設定で決まっている");

      const log = await db.auditLog.findFirstOrThrow({
        where: { entityType: "notificationSetting", entityId: "company" },
        orderBy: { occurredAt: "desc" },
      });
      expect(log.changes).toEqual({ 受注と出荷: { before: "通知する", after: "通知する(必須)" } });
    } finally {
      await saveNotificationPolicies(admin, original);
      await db.notificationPreference.deleteMany({ where: { userId: sales.actor.id } });
    }
    expect(await send("SALES", "元の設定")).toBe(1);
  });

  it("通知しない種類を必須にした設定と、種類が欠けた設定は受け付けない", async () => {
    const policies = await getNotificationPolicies();
    expect(policiesSchema.safeParse({ policies }).success).toBe(true);
    expect(policiesSchema.safeParse({ policies: policies.slice(1) }).success).toBe(false);
    expect(policiesSchema.safeParse({ policies: [...policies.slice(1), policies[1]] }).success).toBe(false);
    const contradictory = policies.map((row) => ({ ...row, isEnabled: false, isRequired: true }));
    expect(policiesSchema.safeParse({ policies: contradictory }).success).toBe(false);
  });

  it("一覧は自分宛てだけを種類と既読で絞り込み、ほかの人の通知は既読にできない", async () => {
    const title = `一覧の試験${Date.now()}`;
    await send("QUALITY", title);
    await send("QUALITY", title);
    const list = (status: string, userId = sales.actor.id) =>
      listNotifications(userId, notificationListSchema.parse({ q: title, category: "QUALITY", status }));
    const { rows, total } = await list("UNREAD");
    expect(total).toBe(2);
    expect((await list("ALL", admin.actor.id)).total).toBe(0);
    await markNotificationsRead(admin.actor.id, [rows[0]!.id]);
    expect((await list("UNREAD")).total).toBe(2);
    await markNotificationsRead(sales.actor.id, [rows[0]!.id]);
    expect([(await list("UNREAD")).total, (await list("READ")).total]).toEqual([1, 1]);
  });
});

describe("業務の基準", () => {
  it("変更した項目だけを記録し、範囲の外の値は受け付けない", async () => {
    const original = await getSystemSetting();
    expect(systemSettingSchema.safeParse({ ...original, overtimeLimitHours: 0 }).success).toBe(false);
    expect(systemSettingSchema.safeParse({ ...original, slowMovingDays: 1.5 }).success).toBe(false);
    const count = () => db.auditLog.count({ where: { entityType: "companySetting" } });
    const before = await count();
    try {
      await updateSystemSetting(admin, { ...original, overtimeLimitHours: original.overtimeLimitHours + 1 });
      expect((await getSystemSetting()).overtimeLimitHours).toBe(original.overtimeLimitHours + 1);
      await updateSystemSetting(admin, { ...original, overtimeLimitHours: original.overtimeLimitHours + 1 });
      expect(await count(), "同じ内容の保存は記録しない").toBe(before + 1);
    } finally {
      await updateSystemSetting(admin, original);
    }
    const log = await db.auditLog.findFirstOrThrow({
      where: { entityType: "companySetting" },
      orderBy: { occurredAt: "desc" },
    });
    expect(log.changes).toEqual({
      "1か月の残業の上限(時間)": {
        before: String(original.overtimeLimitHours + 1),
        after: String(original.overtimeLimitHours),
      },
    });
  });
});

describe("部署と品目の区分", () => {
  it("部署の一覧は、在籍中と退職した社員を分けて数える", async () => {
    const rows = await listDepartmentUsage();
    expect(rows.reduce((total, row) => total + row.active + row.retired, 0)).toBe(await db.employee.count());
    expect(rows.reduce((total, row) => total + row.retired, 0)).toBe(
      await db.employee.count({ where: { retirementDate: { lt: new Date(`${today}T00:00:00Z`) } } }),
    );
    expect(rows.map((row) => row.name)).toEqual((await listDepartments()).map((row) => row.name));
  });

  it("削除した部署と区分は、ID と内容を監査ログに残す", async () => {
    const before = (await listDepartments()).map(({ id, name }) => ({ departmentId: id, name }));
    await saveDepartments(admin, { departments: [...before, { departmentId: "", name: "臨時部" }] });
    const { id } = await db.department.findUniqueOrThrow({ where: { name: "臨時部" } });
    await saveDepartments(admin, { departments: before });
    expect((await logsOf(id)).map(({ action, changes }) => [action, changes])).toEqual([
      ["CREATE", { 部署名: { before: "", after: "臨時部" } }],
      ["DELETE", { 部署名: { before: "臨時部", after: "" } }],
    ]);

    for (const service of [productCategories, materialCategories]) {
      const row = await service.create(admin, createCategorySchema.parse({ code: "adm-1", name: "臨時区分", sortOrder: "990" }));
      await service.remove(admin, row.id);
      const log = (await logsOf(row.id)).at(-1)!;
      expect(log).toMatchObject({ action: "DELETE", entityId: row.id, actorId: admin.actor.id });
      expect(log.changes).toMatchObject({ 名前: { before: "臨時区分", after: "" } });
    }
  });

  it("区分の一覧は、使っている品目の数を示す", async () => {
    const [products, materials] = await Promise.all([listProductCategoryUsage(), listMaterialCategoryUsage()]);
    expect(products.reduce((total, row) => total + row._count.products, 0)).toBe(await db.product.count());
    expect(materials.reduce((total, row) => total + row._count.materials, 0)).toBe(await db.material.count());
  });

  it("マスタの一覧は、参照できるマスタだけを、登録の数とともに示す", async () => {
    const all = (await loadMasterOverview(admin.actor.permissions)).flatMap(({ masters }) => masters);
    expect(all.map((row) => row.href)).toEqual(MASTER_GROUPS.flatMap(({ masters }) => masters.map((row) => row.href)));
    expect(all.find((row) => row.href === "/customers")).toMatchObject({
      total: await db.customer.count(),
      inactive: await db.customer.count({ where: { isActive: false } }),
      canEdit: true,
    });
    const some = await loadMasterOverview(new Set(["customers.view"]));
    expect(some.flatMap(({ masters }) => masters.map((row) => [row.href, row.canEdit]))).toEqual([["/customers", false]]);
    expect(await loadMasterOverview(new Set())).toEqual([]);
  });
});

describe("監査ログの絞り込み", () => {
  it("日付、利用者、業務、操作を組み合わせて絞り込む", async () => {
    const { id } = await createRole(admin, roleInput());
    await deleteRole(admin, id);
    const list = (params: Record<string, string>) =>
      listAuditLogs(auditLogListSchema.parse({ from: today, to: today, size: "100", ...params }));

    const { rows, total } = await list({ user: admin.actor.id, module: "system", action: "DELETE" });
    expect(total).toBeGreaterThan(0);
    expect(rows.some((row) => row.entityId === id)).toBe(true);
    for (const row of rows) {
      expect(row).toMatchObject({ action: "DELETE", actorId: admin.actor.id });
      expect(["user", "role", "companySetting", "notificationSetting", "auditLog"]).toContain(row.entityType);
    }
    expect((await list({ q: id, module: "sales" })).total).toBe(0);
    expect((await list({ q: id, user: sales.actor.id })).total).toBe(0);
    // ID で探すと、削除したあとも、登録からの記録をたどれる
    expect((await list({ q: id, dir: "asc" })).rows.map((row) => row.action)).toEqual(["CREATE", "DELETE"]);
    // 業務に含まれない対象の指定は無視する
    expect(auditLogListSchema.parse({ module: "sales", entity: "role" }).entity).toBe("ALL");
  });
});
