import "server-only";
import type { AuditLogListParams } from "@/features/audit-logs/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditEntityType } from "@/lib/audit";
import { endOfBusinessDay, startOfBusinessDay } from "@/lib/format";
import { db } from "@/server/db";

/** CSV 出力の上限。超える場合は期間で絞り込んでもらう */
export const AUDIT_EXPORT_LIMIT = 10_000;

function whereOf({ q, action, entity, from, to }: AuditLogListParams): Prisma.AuditLogWhereInput {
  return {
    ...(q && {
      OR: [
        { actorName: { contains: q, mode: "insensitive" } },
        { entityLabel: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
      ],
    }),
    ...(action !== "ALL" && { action }),
    ...(entity !== "ALL" && { entityType: entity }),
    ...((from || to) && {
      occurredAt: {
        ...(from && { gte: startOfBusinessDay(from) }),
        ...(to && { lt: endOfBusinessDay(to) }),
      },
    }),
  };
}

const orderOf = ({ dir }: AuditLogListParams): Prisma.AuditLogOrderByWithRelationInput[] => [
  { occurredAt: dir },
  { id: dir },
];

export async function listAuditLogs(params: AuditLogListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listAuditLogsForExport(params: AuditLogListParams) {
  return db.auditLog.findMany({
    where: whereOf(params),
    orderBy: orderOf(params),
    take: AUDIT_EXPORT_LIMIT,
  });
}

export async function listRecentAuditLogs(limit: number) {
  return db.auditLog.findMany({
    orderBy: { occurredAt: "desc" },
    take: limit,
    select: { id: true, occurredAt: true, actorName: true, action: true, summary: true },
  });
}

/** 伝票の画面に表示する履歴の上限 */
const HISTORY_LIMIT = 50;

/** 伝票と、関連する伝票への操作。金額を含む変更の内容は返さないため、伝票を参照できる人に見せてよい */
export async function listDocumentHistory(targets: { entityType: AuditEntityType; ids: string[] }[]) {
  return db.auditLog.findMany({
    where: { OR: targets.map(({ entityType, ids }) => ({ entityType, entityId: { in: ids } })) },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: HISTORY_LIMIT,
    select: { id: true, occurredAt: true, actorName: true, action: true, summary: true, changes: true },
  });
}

export async function listUserHistory(userId: string, limit: number) {
  return db.auditLog.findMany({
    where: { OR: [{ actorId: userId }, { entityType: "user", entityId: userId }] },
    orderBy: { occurredAt: "desc" },
    take: limit,
    select: { id: true, occurredAt: true, actorName: true, action: true, summary: true },
  });
}
