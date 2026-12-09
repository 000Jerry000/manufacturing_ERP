import "server-only";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_KEYS,
  type NotificationListParams,
  type PoliciesInput,
  type PreferencesInput,
} from "@/features/notifications/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { NotificationCategory } from "@/generated/prisma/enums";
import { diffDescriptions } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { type DbClient, db } from "@/server/db";
import { pageOf } from "@/server/list-query";

export type NotificationContent = {
  category: NotificationCategory;
  title: string;
  body?: string;
  href?: string;
  /** 同じ目印の通知を既に受け取った人には、もう送らない(毎日の確認で、同じ警告を繰り返さない) */
  dedupeKey?: string;
};

/** 会社全体で止めた種類は、だれにも送らない。必須でない種類は、自分で止めた人を除く */
async function recipientsOf(client: DbClient, category: NotificationCategory, userIds: string[]) {
  const policy = await client.notificationPolicy.findUniqueOrThrow({ where: { category } });
  if (!policy.isEnabled) return [];
  if (policy.isRequired) return userIds;
  const stopped = await client.notificationPreference.findMany({
    where: { category, isEnabled: false, userId: { in: userIds } },
    select: { userId: true },
  });
  return userIds.filter((id) => !stopped.some((row) => row.userId === id));
}

export async function notify(
  client: DbClient,
  context: ServiceContext,
  userIds: string[],
  content: NotificationContent,
) {
  if (userIds.length === 0) return 0;
  const recipients = await recipientsOf(client, content.category, userIds);
  if (recipients.length === 0) return 0;
  const createdAt = nowOf(context);
  const { count } = await client.notification.createMany({
    data: recipients.map((userId) => ({ userId, createdAt, ...content })),
    skipDuplicates: content.dedupeKey !== undefined,
  });
  return count;
}

// ---- 自分に届いた通知 --------------------------------------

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

/** ヘッダーのベルに表示する形。画面の移動や、一定の間隔で読み直す */
export async function getNotificationSummary(userId: string) {
  const { unreadCount, items } = await getNotifications(userId);
  return {
    unreadCount,
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      href: item.href,
      isRead: item.readAt !== null,
      createdAt: formatDateTime(item.createdAt),
    })),
  };
}

export type NotificationSummary = Awaited<ReturnType<typeof getNotificationSummary>>;

export async function listNotifications(userId: string, params: NotificationListParams) {
  const { q, category, status } = params;
  const where: Prisma.NotificationWhereInput = {
    userId,
    ...(category !== "ALL" && { category }),
    ...(status !== "ALL" && { readAt: status === "UNREAD" ? null : { not: null } }),
    ...(q && {
      OR: [{ title: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }],
    }),
  };
  const [total, rows] = await Promise.all([
    db.notification.count({ where }),
    db.notification.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 自分宛ての通知だけを既読にする。ids を省略するとすべて既読にする */
export async function markNotificationsRead(userId: string, ids?: string[]) {
  await db.notification.updateMany({
    where: { userId, readAt: null, ...(ids && { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
}

// ---- 設定 --------------------------------------------------

/** 会社全体の決まり。画面の並びは NOTIFICATION_CATEGORIES と同じ */
export async function getNotificationPolicies() {
  const rows = await db.notificationPolicy.findMany();
  return NOTIFICATION_CATEGORY_KEYS.map((category) => {
    const { isEnabled, isRequired } = rows.find((row) => row.category === category)!;
    return { category, isEnabled, isRequired };
  });
}

/** 自分の設定。会社で決めた種類は locked にし、画面で変えられないことを示す */
export async function getNotificationPreferences(userId: string) {
  const [policies, rows] = await Promise.all([
    getNotificationPolicies(),
    db.notificationPreference.findMany({ where: { userId } }),
  ]);
  return policies.map(({ category, isEnabled, isRequired }) => ({
    category,
    isEnabled: isEnabled && (isRequired || (rows.find((row) => row.category === category)?.isEnabled ?? true)),
    locked: !isEnabled ? ("STOPPED" as const) : isRequired ? ("REQUIRED" as const) : null,
  }));
}

const onOff = (isEnabled: boolean) => (isEnabled ? "受け取る" : "受け取らない");

export async function saveNotificationPreferences(context: ServiceContext, { preferences }: PreferencesInput) {
  const userId = context.actor!.id;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const [policies, before] = await Promise.all([
      tx.notificationPolicy.findMany(),
      tx.notificationPreference.findMany({ where: { userId } }),
    ]);
    const beforeOf = (category: NotificationCategory) =>
      before.find((row) => row.category === category)?.isEnabled ?? true;
    const changed = preferences.filter((row) => row.isEnabled !== beforeOf(row.category));
    const fixed = changed.find(({ category }) => {
      const policy = policies.find((row) => row.category === category)!;
      return policy.isRequired || !policy.isEnabled;
    });
    if (fixed) {
      throw new BusinessError(
        `「${NOTIFICATION_CATEGORIES[fixed.category].label}」は、会社の設定で決まっているため変更できません。`,
      );
    }
    if (changed.length === 0) return;
    for (const { category, isEnabled } of changed) {
      await tx.notificationPreference.upsert({
        where: { userId_category: { userId, category } },
        create: { userId, category, isEnabled },
        update: { isEnabled },
      });
    }
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "notificationSetting",
      entityId: userId,
      entityLabel: context.actor!.name,
      summary: "自分の通知の設定を変更しました",
      changes: Object.fromEntries(
        changed.map(({ category, isEnabled }) => [
          NOTIFICATION_CATEGORIES[category].label,
          { before: onOff(!isEnabled), after: onOff(isEnabled) },
        ]),
      ),
    });
  });
}

const policyLabel = ({ isEnabled, isRequired }: { isEnabled: boolean; isRequired: boolean }) =>
  !isEnabled ? "通知しない" : isRequired ? "通知する(必須)" : "通知する";

export async function saveNotificationPolicies(context: ServiceContext, { policies }: PoliciesInput) {
  await db.$transaction(async (tx) => {
    const before = await tx.$queryRaw<{ category: NotificationCategory; isEnabled: boolean; isRequired: boolean }[]>`
      SELECT category, is_enabled AS "isEnabled", is_required AS "isRequired"
      FROM notification_policies ORDER BY category FOR UPDATE`;
    const describe = (rows: typeof before) =>
      Object.fromEntries(rows.map((row) => [NOTIFICATION_CATEGORIES[row.category].label, policyLabel(row)]));
    const changes = diffDescriptions(describe(before), describe(policies));
    if (Object.keys(changes).length === 0) return;
    for (const { category, ...data } of policies) {
      await tx.notificationPolicy.update({ where: { category }, data });
    }
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "notificationSetting",
      entityId: "company",
      entityLabel: "会社全体",
      summary: "会社全体の通知の設定を変更しました",
      changes,
    });
  });
}
