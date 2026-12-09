import "server-only";
import { z } from "zod";
import { type AuditLogListParams, NO_ACTOR } from "@/features/audit-logs/schema";
import { PAGE_REMAINS_AFTER_DELETE } from "@/features/audit-logs/targets";
import type { Prisma } from "@/generated/prisma/client";
import { AUDIT_MODULES, type AuditEntityType } from "@/lib/audit";
import { endOfBusinessDay, formatCount, startOfBusinessDay } from "@/lib/format";
import { BusinessError } from "@/server/context";
import { db } from "@/server/db";

/** 出力の上限。超える場合は期間で絞り込んでもらう */
export const AUDIT_EXPORT_LIMIT = 10_000;

function whereOf({
  q,
  action,
  user,
  module,
  entity,
  from,
  to,
}: AuditLogListParams): Prisma.AuditLogWhereInput {
  return {
    ...(q && {
      OR: [
        { actorName: { contains: q, mode: "insensitive" } },
        { entityLabel: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
        { entityId: q.toLowerCase() },
      ],
    }),
    ...(action !== "ALL" && { action }),
    ...(user !== "ALL" && { actorId: user === NO_ACTOR ? null : user }),
    ...(entity !== "ALL"
      ? { entityType: entity }
      : module !== "ALL" && { entityType: { in: [...AUDIT_MODULES[module].entities] } }),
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

/** 一覧の記録のうち、対象がそのあとに削除されたもの。「種類:ID」で返す */
export async function findDeletedTargets(rows: { entityType: string; entityId: string | null }[]) {
  const deleted = await db.auditLog.findMany({
    where: {
      action: "DELETE",
      entityId: { in: rows.flatMap((row) => row.entityId ?? []) },
      entityType: { notIn: [...PAGE_REMAINS_AFTER_DELETE] },
    },
    select: { entityType: true, entityId: true },
  });
  return new Set(deleted.map((row) => `${row.entityType}:${row.entityId}`));
}

export async function listAuditActors() {
  return db.user.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, email: true } });
}

/** 一覧で選んだ行だけを出力するときは、条件に一致する件数が多くても出力できるように、ids で絞り込む */
export async function listAuditLogsForExport(params: AuditLogListParams, ids?: readonly string[]) {
  const where = { ...whereOf(params), ...(ids && { id: { in: ids.filter((id) => z.uuid().safeParse(id).success) } }) };
  const total = await db.auditLog.count({ where });
  if (total > AUDIT_EXPORT_LIMIT) {
    const limit = formatCount(AUDIT_EXPORT_LIMIT);
    throw new BusinessError(`一度に出力できるのは${limit}件までです。期間などで絞り込んでください。`);
  }
  return db.auditLog.findMany({ where, orderBy: orderOf(params) });
}

/** ホームに表示する最近の操作。件数の多い通常のログインとログアウトは除き、ログインの失敗は残す */
export async function listRecentAuditLogs(limit: number) {
  return db.auditLog.findMany({
    where: { action: { notIn: ["LOGIN", "LOGOUT"] } },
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
