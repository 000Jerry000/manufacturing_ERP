import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { type NotificationContent, notify } from "@/features/notifications/service";
import type { Permission } from "@/lib/permissions";
import { BusinessError, type ServiceContext } from "@/server/context";

/** 見積・受注・発注などで共通の、申請と承認の規則 */

/** 権限を持つ有効な利用者。システム管理者は全権限を持つが、通知が集中するため含めない */
export async function usersWithPermission(tx: Prisma.TransactionClient, permission: Permission) {
  const users = await tx.user.findMany({
    where: { isActive: true, roles: { some: { role: { permissions: { some: { permission } } } } } },
    select: { id: true },
  });
  return users.map((user) => user.id);
}

/** 種類を省略すると、承認者には「承認の依頼」、申請者には「申請の結果」として知らせる */
type ApprovalTarget = { title: string; body: string; href: string; category?: NotificationContent["category"] };

/** 承認できる人に、申請があったことを知らせる */
export async function notifyApprovers(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  permission: Permission,
  target: ApprovalTarget,
) {
  const approvers = await usersWithPermission(tx, permission);
  await notify(
    tx,
    context,
    approvers.filter((id) => id !== context.actor?.id),
    { category: "APPROVAL_REQUEST", ...target },
  );
}

/** 申請者に結果を知らせる。自分で処理した場合は通知しない */
export async function notifyRequester(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  requesterId: string | null,
  target: ApprovalTarget,
) {
  if (requesterId && requesterId !== context.actor?.id) {
    await notify(tx, context, [requesterId], { category: "APPROVAL_RESULT", ...target });
  }
}

/** 申請した本人による承認を防ぐ(少人数でも運用できるよう、システム管理者は除く) */
export function assertNotSelfApproval(context: ServiceContext, requesterId: string | null) {
  if (requesterId && context.actor?.id === requesterId && !context.actor.isAdmin) {
    throw new BusinessError("自分が申請したものは承認できません。ほかの承認者に依頼してください。");
  }
}

export function assertStatus<S extends string>(
  status: S,
  allowed: readonly S[],
  message: string,
): void {
  if (!allowed.includes(status)) throw new BusinessError(message);
}
