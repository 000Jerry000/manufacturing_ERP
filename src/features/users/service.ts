import "server-only";
import { randomInt } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { UserInput } from "@/features/users/schema";
import { diffChanges } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { clearAttempts } from "@/server/auth/attempts";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { lockRow } from "@/server/locks";
import { notify } from "@/features/notifications/service";

const CHANGE_LABELS = {
  name: "氏名",
  nameKana: "フリガナ",
  email: "ログインID(メールアドレス)",
  roles: "ロール",
  employee: "社員",
};

const employeeLabel = (employee: { code: string; name: string } | null) =>
  employee ? `${employee.code} ${employee.name}` : "";

/** 在籍中の社員だけをひも付けられる。重複は DB の一意制約で防ぐ */
async function findLinkableEmployee(
  tx: Prisma.TransactionClient,
  employeeId: string | null,
  currentEmployeeId: string | null = null,
) {
  if (!employeeId) return null;
  // 確認している間に退職処理が行われないよう、社員の行をロックする
  await lockRow(tx, "employees", employeeId);
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
  if (employee.retirementDate && employee.id !== currentEmployeeId) {
    const message = "在籍中の社員を選択してください。";
    throw new BusinessError(message, { employeeId: message });
  }
  return employee;
}

/** 見間違えやすい文字(0/O、1/l/I)を除いた仮パスワード。英字と数字を必ず含む */
export function generateTemporaryPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const pick = (source: string, length: number) =>
    Array.from({ length }, () => source[randomInt(source.length)]).join("");
  return `${pick(letters, 5)}-${pick(digits, 4)}-${pick(letters, 5)}`;
}

/**
 * 管理者の増減が同時に行われても「管理者が 0 人」にならないよう、判定前に直列化する。
 * 社員の行もロックする処理では、デッドロックを避けるため必ずこちらを先に呼ぶ。
 */
export async function lockAdministrators(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
}

async function assertAnotherActiveAdmin(tx: Prisma.TransactionClient, exceptUserId: string) {
  const others = await tx.user.count({
    where: {
      id: { not: exceptUserId },
      isActive: true,
      roles: { some: { role: { code: "ADMIN" } } },
    },
  });
  if (others === 0) {
    throw new BusinessError("有効なシステム管理者が1人もいなくなるため、この操作は行えません。");
  }
}

async function findUserForUpdate(tx: Prisma.TransactionClient, id: string) {
  const user = await tx.user.findUnique({
    where: { id },
    include: {
      roles: { orderBy: { role: { sortOrder: "asc" } }, include: { role: true } },
      employee: true,
    },
  });
  if (!user) throw new BusinessError("対象の利用者が見つかりません。");
  return user;
}

async function findRoles(tx: Prisma.TransactionClient, codes: UserInput["roleCodes"]) {
  const roles = await tx.role.findMany({ where: { code: { in: codes } }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  if (roles.length === codes.length) return roles;
  const message = "選択したロールが見つかりません。画面を再読み込みしてください。";
  throw new BusinessError(message, { roleCodes: message });
}

async function assertEmployeeNotLinked(
  tx: Prisma.TransactionClient,
  employeeId: string | null,
  exceptUserId?: string,
) {
  if (!employeeId) return;
  const linked = await tx.user.findUnique({ where: { employeeId } });
  if (linked && linked.id !== exceptUserId) {
    const message = `この社員には、既に利用者「${linked.name}」がひも付いています。`;
    throw new BusinessError(message, { employeeId: message });
  }
}

function rethrowDuplicateEmail(error: unknown): never {
  if (isUniqueViolation(error)) {
    const message = "このメールアドレスは既に登録されています。";
    throw new BusinessError(message, { email: message });
  }
  throw error;
}

/** password を省略すると仮パスワードを発行し、初回ログイン時に変更を求める */
export async function createUser(
  context: ServiceContext,
  input: UserInput,
  options: { password?: string } = {},
) {
  const password = options.password ?? generateTemporaryPassword();
  const passwordHash = await hashPassword(password);

  const user = await db
    .$transaction(async (tx) => {
      const roles = await findRoles(tx, input.roleCodes);
      const employee = await findLinkableEmployee(tx, input.employeeId);
      await assertEmployeeNotLinked(tx, input.employeeId);
      const created = await tx.user.create({
        data: {
          employeeId: input.employeeId,
          name: input.name,
          nameKana: input.nameKana,
          email: input.email,
          emailVerified: true,
          mustChangePassword: options.password === undefined,
          roles: { create: roles.map((role) => ({ roleId: role.id })) },
        },
      });
      await tx.account.create({
        data: {
          userId: created.id,
          accountId: created.id,
          providerId: "credential",
          password: passwordHash,
        },
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "user",
        entityId: created.id,
        entityLabel: created.name,
        summary: `利用者「${created.name}」を登録しました`,
        changes: diffChanges(
          { name: "", nameKana: "", email: "", roles: "", employee: "" },
          {
            ...input,
            roles: roles.map((role) => role.name).join("、"),
            employee: employeeLabel(employee),
          },
          CHANGE_LABELS,
        ),
      });
      return created;
    })
    .catch(rethrowDuplicateEmail);

  return { id: user.id, temporaryPassword: options.password ? null : password };
}

export async function updateUser(context: ServiceContext, userId: string, input: UserInput) {
  await db
    .$transaction(async (tx) => {
      await lockAdministrators(tx);
      const before = await findUserForUpdate(tx, userId);
      const roles = await findRoles(tx, input.roleCodes);
      const employee = await findLinkableEmployee(tx, input.employeeId, before.employeeId);
      await assertEmployeeNotLinked(tx, input.employeeId, userId);

      const wasAdmin = before.roles.some((row) => row.role.code === "ADMIN");
      const isAdmin = input.roleCodes.includes("ADMIN");
      if (wasAdmin && !isAdmin) {
        if (context.actor?.id === userId) {
          throw new BusinessError("自分自身からシステム管理者ロールを外すことはできません。");
        }
        await assertAnotherActiveAdmin(tx, userId);
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          name: input.name,
          nameKana: input.nameKana,
          email: input.email,
          employeeId: input.employeeId,
        },
      });
      await tx.userRole.deleteMany({
        where: { userId, roleId: { notIn: roles.map((role) => role.id) } },
      });
      await tx.userRole.createMany({
        data: roles.map((role) => ({ userId, roleId: role.id })),
        skipDuplicates: true,
      });

      const changes = diffChanges(
        {
          name: before.name,
          nameKana: before.nameKana,
          email: before.email,
          roles: before.roles.map((row) => row.role.name).join("、"),
          employee: employeeLabel(before.employee),
        },
        {
          ...input,
          roles: roles.map((role) => role.name).join("、"),
          employee: employeeLabel(employee),
        },
        CHANGE_LABELS,
      );
      if (Object.keys(changes).length === 0) return;

      const rolesChanged = CHANGE_LABELS.roles in changes;
      await writeAudit(tx, context, {
        action: rolesChanged ? "PERMISSION_CHANGE" : "UPDATE",
        entityType: "user",
        entityId: userId,
        entityLabel: input.name,
        summary: `利用者「${input.name}」の${rolesChanged ? "ロールなどの" : ""}登録内容を変更しました`,
        changes,
      });
      if (rolesChanged && context.actor?.id !== userId) {
        await notify(tx, context, [userId], {
          title: "ロールが変更されました",
          category: "ACCOUNT",
          body: `現在のロール: ${roles.map((role) => role.name).join("、")}`,
        });
      }
    })
    .catch(rethrowDuplicateEmail);
}

export async function setUserActive(context: ServiceContext, userId: string, isActive: boolean) {
  await db.$transaction((tx) => setUserActiveIn(tx, context, userId, isActive));
}

/** 社員の退職処理など、ほかの更新と同じトランザクションで利用停止にする場合に使う */
export async function setUserActiveIn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  userId: string,
  isActive: boolean,
) {
  await lockAdministrators(tx);
  const user = await findUserForUpdate(tx, userId);
  if (user.isActive === isActive) return;

  if (!isActive) {
    if (context.actor?.id === userId) {
      throw new BusinessError("自分自身を利用停止にすることはできません。");
    }
    if (user.roles.some((row) => row.role.code === "ADMIN")) {
      await assertAnotherActiveAdmin(tx, userId);
    }
    // ログイン中の端末も直ちに使えなくする
    await tx.session.deleteMany({ where: { userId } });
  } else if (user.employee?.retirementDate) {
    throw new BusinessError("退職済みの社員のアカウントは再開できません。");
  }

  await tx.user.update({ where: { id: userId }, data: { isActive } });
  await writeAudit(tx, context, {
    action: "STATUS_CHANGE",
    entityType: "user",
    entityId: userId,
    entityLabel: user.name,
    summary: `利用者「${user.name}」を${isActive ? "利用再開" : "利用停止"}にしました`,
    changes: {
      状態: {
        before: user.isActive ? "利用中" : "利用停止",
        after: isActive ? "利用中" : "利用停止",
      },
    },
  });
}

/** 仮パスワードを発行する。平文はこの戻り値でしか得られず、どこにも保存しない */
export async function resetPassword(context: ServiceContext, userId: string) {
  if (context.actor?.id === userId) {
    throw new BusinessError("自分のパスワードは、右上のメニューの「パスワード変更」から変更してください。");
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await db.$transaction(async (tx) => {
    const user = await findUserForUpdate(tx, userId);
    await tx.account.updateMany({
      where: { userId, providerId: "credential" },
      data: { password: passwordHash },
    });
    await tx.user.update({ where: { id: userId }, data: { mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId } });
    await writeAudit(tx, context, {
      action: "PASSWORD_RESET",
      entityType: "user",
      entityId: userId,
      entityLabel: user.name,
      summary: `利用者「${user.name}」の仮パスワードを発行しました`,
    });
    // 間違いが続いて止まっていたログインも、すぐに使えるようにする
    await clearAttempts(user.email, tx);
  });
  return { temporaryPassword };
}
