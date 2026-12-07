import "server-only";
import { notify } from "@/features/notifications/service";
import type { RoleCode } from "@/generated/prisma/enums";
import {
  ACTION_LABELS,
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

export async function listRoles() {
  const roles = await db.role.findMany({
    orderBy: { sortOrder: "asc" },
    include: {
      permissions: { select: { permission: true } },
      _count: { select: { users: { where: { user: { isActive: true } } } } },
    },
  });
  return roles.map((role) => ({
    code: role.code,
    name: role.name,
    description: role.description,
    activeUserCount: role._count.users,
    permissions: role.permissions.map((row) => row.permission as Permission),
  }));
}

function permissionLabel(permission: string): string {
  const [key, action] = permission.split(".") as [ModuleKey, PermissionAction];
  return `${moduleDefinition(key).label}(${ACTION_LABELS[action]})`;
}

export async function updateRolePermissions(
  context: ServiceContext,
  code: RoleCode,
  requested: Permission[],
) {
  if (code === "ADMIN") {
    throw new BusinessError("システム管理者は常にすべての権限を持つため、変更できません。");
  }
  if (requested.some((permission) => !GRANTABLE_PERMISSIONS.includes(permission))) {
    throw new BusinessError("システム管理者専用の権限は付与できません。");
  }
  const next = withRequiredViews(requested);

  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM roles WHERE code = ${code}::"RoleCode" FOR UPDATE`;
    const role = await tx.role.findUniqueOrThrow({
      where: { code },
      include: { permissions: true, users: { where: { user: { isActive: true } } } },
    });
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
        title: "利用できる機能が変わりました",
        body: `ロール「${role.name}」の権限が変更されました。`,
      },
    );
  });
}
