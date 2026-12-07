import "server-only";
import { type ServiceContext, nowOf } from "@/server/context";
import { type DbClient, db } from "@/server/db";

type NotificationContent = { title: string; body?: string; href?: string };

export async function notify(
  client: DbClient,
  context: ServiceContext,
  userIds: string[],
  content: NotificationContent,
) {
  if (userIds.length === 0) return;
  const createdAt = nowOf(context);
  await client.notification.createMany({ data: userIds.map((userId) => ({ userId, createdAt, ...content })) });
}

const RECENT_LIMIT = 20;

export async function getNotifications(userId: string) {
  const [unreadCount, items] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: RECENT_LIMIT,
      select: { id: true, title: true, body: true, href: true, readAt: true, createdAt: true },
    }),
  ]);
  return { unreadCount, items };
}

/** 自分宛ての通知だけを既読にする。ids を省略するとすべて既読にする */
export async function markNotificationsRead(userId: string, ids?: string[]) {
  await db.notification.updateMany({
    where: { userId, readAt: null, ...(ids && { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
}
