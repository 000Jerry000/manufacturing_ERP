import "server-only";
import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import type { RoleCode } from "@/generated/prisma/enums";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import { auth } from "@/server/auth/auth";
import type { Actor, ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { originFromHeaders } from "@/server/request-origin";

export type CurrentUser = Actor & {
  email: string;
  /** ひも付く社員。社員以外のアカウントでは null */
  employeeId: string | null;
  roleNames: string[];
  mustChangePassword: boolean;
};

const KNOWN_PERMISSIONS = new Set<string>(ALL_PERMISSIONS);

export function resolvePermissions(
  roles: { code: RoleCode; permissions: { permission: string }[] }[],
): { isAdmin: boolean; permissions: ReadonlySet<Permission> } {
  if (roles.some((role) => role.code === "ADMIN")) {
    return { isAdmin: true, permissions: new Set(ALL_PERMISSIONS) };
  }
  const granted = roles.flatMap((role) => role.permissions.map((row) => row.permission));
  return {
    isAdmin: false,
    // 廃止済みの権限が DB に残っていても無視する
    permissions: new Set(granted.filter((p): p is Permission => KNOWN_PERMISSIONS.has(p))),
  };
}

/**
 * ログイン中の利用者を返す。未ログイン・利用停止中なら null。
 * 権限変更や利用停止を即時に反映するため、リクエストごとに DB を参照する。
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      employeeId: true,
      isActive: true,
      mustChangePassword: true,
      roles: {
        orderBy: { role: { sortOrder: "asc" } },
        select: {
          role: {
            select: { code: true, name: true, permissions: { select: { permission: true } } },
          },
        },
      },
    },
  });
  if (!user?.isActive) return null;

  const roles = user.roles.map((row) => row.role);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    employeeId: user.employeeId,
    mustChangePassword: user.mustChangePassword,
    roleNames: roles.map((role) => role.name),
    ...resolvePermissions(roles),
  };
});

/** 画面用: 未ログインならログイン画面へ、仮パスワードのままなら変更画面へ移動させる */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/password-change");
  return user;
}

/** 画面用: 権限がなければ 403 画面を表示する */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.permissions.has(permission)) forbidden();
  return user;
}

export async function getRequestOrigin(): Promise<Pick<ServiceContext, "ipAddress" | "userAgent">> {
  return originFromHeaders(await headers());
}
