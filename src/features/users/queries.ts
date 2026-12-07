import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { UserListParams } from "@/features/users/schema";
import { toKatakana } from "@/lib/search-text";
import { db } from "@/server/db";

/** 呼び出し側の画面・Route Handler で users.view を確認してから使うこと */

const userListSelect = {
  id: true,
  name: true,
  nameKana: true,
  email: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  employee: {
    select: { id: true, code: true, name: true, department: { select: { name: true } } },
  },
  roles: {
    orderBy: { role: { sortOrder: "asc" } },
    select: { role: { select: { code: true, name: true } } },
  },
} satisfies Prisma.UserSelect;

export type UserListRow = Prisma.UserGetPayload<{ select: typeof userListSelect }>;

function whereOf({ q, role, status }: UserListParams): Prisma.UserWhereInput {
  return {
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { nameKana: { contains: toKatakana(q) } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    }),
    ...(role !== "ALL" && { roles: { some: { role: { code: role } } } }),
    ...(status !== "all" && { isActive: status === "active" }),
  };
}

function orderOf({ sort, dir }: UserListParams): Prisma.UserOrderByWithRelationInput[] {
  // 未ログインの利用者は並び順によらず末尾に置く
  const primary =
    sort === "lastLoginAt" ? { lastLoginAt: { sort: dir, nulls: "last" as const } } : { [sort]: dir };
  return [primary, { id: "asc" }];
}

export async function listUsers(params: UserListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      select: userListSelect,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listUsersForExport(params: UserListParams) {
  return db.user.findMany({
    where: whereOf(params),
    select: userListSelect,
    orderBy: orderOf(params),
  });
}

export async function getUserDetail(id: string): Promise<UserListRow | null> {
  return db.user.findUnique({ where: { id }, select: userListSelect });
}

export async function listRoleOptions() {
  return db.role.findMany({
    orderBy: { sortOrder: "asc" },
    select: { code: true, name: true, description: true },
  });
}
