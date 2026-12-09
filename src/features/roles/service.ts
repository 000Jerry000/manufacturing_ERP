import "server-only";
import { notify } from "@/features/notifications/service";
import type { CreateRoleInput, RoleInput } from "@/features/roles/schema";
import type { Prisma } from "@/generated/prisma/client";
import { type Column, describe, diffDescriptions, removedDescription } from "@/lib/audit";
import {
  ACTION_LABELS,
  ALL_PERMISSIONS,
  GRANTABLE_PERMISSIONS,
  type ModuleKey,
  type Permission,
  type PermissionAction,
  moduleDefinition,
  withRequiredViews,
} from "@/lib/permissions";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { rethrowDuplicateCode } from "@/server/masters";

const orderBy = [{ sortOrder: "asc" as const }, { code: "asc" as const }];

export async function listRoles() {
  const roles = await db.role.findMany({
    orderBy,
    include: {
      permissions: { select: { permission: true } },
      _count: { select: { users: true } },
      users: { where: { user: { isActive: true } }, select: { userId: true } },
    },
  });
  return roles.map((role) => ({
    id: role.id,
    version: role.version,
    code: role.code,
    name: role.name,
    description: role.description,
    sortOrder: role.sortOrder,
    isSystem: role.isSystem,
    userCount: role._count.users,
    activeUserCount: role.users.length,
    permissions: role.permissions.map((row) => row.permission as Permission),
  }));
}

export type RoleRow = Awaited<ReturnType<typeof listRoles>>[number];

function permissionLabel(permission: string): string {
  const [key, action] = permission.split(".") as [ModuleKey, PermissionAction];
  return `${moduleDefinition(key).label}(${ACTION_LABELS[action]})`;
}

/** 機能と操作を行、ロールを列にした、権限の一覧 */
export const permissionMatrixColumns = (roles: RoleRow[]): readonly Column<Permission>[] => [
  ["機能", (permission) => moduleDefinition(permission.split(".")[0] as ModuleKey).label],
  ["操作", (permission) => ACTION_LABELS[permission.split(".")[1] as PermissionAction]],
  ...roles.map(
    (role): Column<Permission> => [
      role.name,
      (permission) => (role.code === "ADMIN" || role.permissions.includes(permission) ? "○" : ""),
    ],
  ),
];

export const PERMISSION_MATRIX_ROWS = ALL_PERMISSIONS;

const ROLE_COLUMNS: readonly Column<{ code: string; name: string; description: string; sortOrder: number }>[] = [
  ["コード", (row) => row.code],
  ["ロール名", (row) => row.name],
  ["説明", (row) => row.description],
  ["表示順", (row) => String(row.sortOrder)],
];

async function assertUniqueName(tx: Prisma.TransactionClient, name: string, id?: string) {
  const existing = await tx.role.findUnique({ where: { name } });
  if (!existing || existing.id === id) return;
  const message = "この名前は既に使われています。";
  throw new BusinessError(message, { name: message });
}

export async function createRole(context: ServiceContext, { copyFrom, ...input }: CreateRoleInput) {
  return db
    .$transaction(async (tx) => {
      await assertUniqueName(tx, input.name);
      const source = copyFrom
        ? await tx.role.findUnique({ where: { code: copyFrom }, include: { permissions: true } })
        : null;
      if (copyFrom && !source) {
        const message = "権限を写すロールが見つかりません。";
        throw new BusinessError(message, { copyFrom: message });
      }
      const permissions = source?.permissions.map((row) => row.permission) ?? [];
      const role = await tx.role.create({
        data: { ...input, permissions: { create: permissions.map((permission) => ({ permission })) } },
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "role",
        entityId: role.id,
        entityLabel: role.name,
        summary: `ロール「${role.name}」を登録しました${source ? `(「${source.name}」の権限を写しました)` : ""}`,
        changes: {
          ...diffDescriptions({}, describe(ROLE_COLUMNS, role)),
          ...Object.fromEntries(permissions.map((code) => [permissionLabel(code), { before: "なし", after: "あり" }])),
        },
      });
      return { id: role.id, code: role.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateRole(context: ServiceContext, id: string, version: number, input: RoleInput) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "roles", id, version);
    const before = await tx.role.findUniqueOrThrow({ where: { id } });
    await assertUniqueName(tx, input.name, id);
    const after = await tx.role.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
    const changes = diffDescriptions(describe(ROLE_COLUMNS, before), describe(ROLE_COLUMNS, after));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "role",
      entityId: id,
      entityLabel: after.name,
      summary: `ロール「${after.name}」の登録内容を変更しました`,
      changes,
    });
  });
}

export async function deleteRole(context: ServiceContext, id: string) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "roles", id);
    const role = await tx.role.findUniqueOrThrow({
      where: { id },
      include: { permissions: true, _count: { select: { users: true } } },
    });
    if (role.isSystem) throw new BusinessError("はじめから用意しているロールは、削除できません。");
    if (role._count.users > 0) {
      throw new BusinessError(
        `「${role.name}」を割り当てた利用者が${role._count.users}名います。利用停止の利用者も含めて、ほかのロールに変えてから削除してください。`,
      );
    }
    await tx.role.delete({ where: { id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "role",
      entityId: id,
      entityLabel: role.name,
      summary: `ロール「${role.name}」を削除しました`,
      changes: {
        ...removedDescription(describe(ROLE_COLUMNS, role)),
        ...Object.fromEntries(role.permissions.map((row) => [permissionLabel(row.permission), { before: "あり", after: "なし" }])),
      },
    });
  });
}

export async function updateRolePermissions(context: ServiceContext, code: string, requested: Permission[]) {
  if (code === "ADMIN") {
    throw new BusinessError("システム管理者は常にすべての権限を持つため、変更できません。");
  }
  if (requested.some((permission) => !GRANTABLE_PERMISSIONS.includes(permission))) {
    throw new BusinessError("システム管理者専用の権限は付与できません。");
  }
  const next = withRequiredViews(requested);

  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM roles WHERE code = ${code} FOR UPDATE`;
    const role = await tx.role.findUnique({
      where: { code },
      include: { permissions: true, users: { where: { user: { isActive: true } } } },
    });
    if (!role) throw new BusinessError("対象のロールが見つかりません。削除された可能性があります。");
    const current = new Set(role.permissions.map((row) => row.permission));
    const added = next.filter((permission) => !current.has(permission));
    const removed = [...current].filter((permission) => !next.includes(permission as Permission));
    if (added.length === 0 && removed.length === 0) return;

    await tx.rolePermission.deleteMany({
      where: { roleId: role.id, permission: { in: removed } },
    });
    await tx.rolePermission.createMany({
      data: added.map((permission) => ({ roleId: role.id, permission })),
    });

    const changes = Object.fromEntries([
      ...added.map((p) => [permissionLabel(p), { before: "なし", after: "あり" }]),
      ...removed
        // カタログから廃止された権限は表示名がないため、記録対象から除く
        .filter((p) => GRANTABLE_PERMISSIONS.includes(p as Permission))
        .map((p) => [permissionLabel(p), { before: "あり", after: "なし" }]),
    ]);
    await writeAudit(tx, context, {
      action: "PERMISSION_CHANGE",
      entityType: "role",
      entityId: role.id,
      entityLabel: role.name,
      summary: `ロール「${role.name}」の権限を変更しました(追加 ${added.length} 件、解除 ${removed.length} 件)`,
      changes,
    });
    await notify(
      tx,
      context,
      role.users.map((row) => row.userId).filter((id) => id !== context.actor?.id),
      {
        category: "ACCOUNT",
        title: "利用できる機能が変わりました",
        body: `ロール「${role.name}」の権限が変更されました。`,
      },
    );
  });
}
