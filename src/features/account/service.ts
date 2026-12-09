import "server-only";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { ChangePasswordInput } from "@/features/account/schema";
import { writeAudit } from "@/server/audit";
import { ATTEMPT_WINDOW_MINUTES, clearAttempts, countAttempt } from "@/server/auth/attempts";
import { type Actor, BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

/** 自分のパスワードを変更し、この端末以外のログインを解除する */
export async function changeOwnPassword(
  context: ServiceContext & { actor: Actor },
  input: Pick<ChangePasswordInput, "currentPassword" | "newPassword">,
  currentSessionToken: string | null,
) {
  const userId = context.actor.id;
  if (!(await countAttempt(userId)).allowed) {
    throw new BusinessError(`現在のパスワードの間違いが続きました。${ATTEMPT_WINDOW_MINUTES}分ほど待ってから、もう一度お試しください。`);
  }
  const account = await db.account.findFirst({ where: { userId, providerId: "credential" } });
  const matches =
    account?.password &&
    (await verifyPassword({ hash: account.password, password: input.currentPassword }));
  if (!matches) {
    const message = "現在のパスワードが正しくありません。";
    throw new BusinessError(message, { currentPassword: message });
  }

  await clearAttempts(userId);

  const password = await hashPassword(input.newPassword);
  await db.$transaction(async (tx) => {
    await tx.account.update({ where: { id: account.id }, data: { password } });
    await tx.user.update({ where: { id: userId }, data: { mustChangePassword: false } });
    await tx.session.deleteMany({
      where: { userId, ...(currentSessionToken && { token: { not: currentSessionToken } }) },
    });
    await writeAudit(tx, context, {
      action: "PASSWORD_CHANGE",
      entityType: "user",
      entityId: userId,
      entityLabel: context.actor.name,
      summary: "自分のパスワードを変更しました",
    });
  });
}
