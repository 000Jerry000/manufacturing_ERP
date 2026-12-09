import "server-only";
import type { AuditAction } from "@/generated/prisma/enums";
import type { AuditChanges, AuditEntityType } from "@/lib/audit";
import type { ServiceContext } from "@/server/context";
import type { DbClient } from "@/server/db";

type AuditEntry = {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string;
  entityLabel?: string;
  summary: string;
  changes?: AuditChanges;
  /** 操作者を特定できない記録(ログイン失敗)で表示名を指定する */
  actorName?: string;
};

/**
 * 監査ログを 1 件記録する。
 * 業務データの更新と同じトランザクションのクライアントを渡し、片方だけ残ることを防ぐ。
 */
export async function writeAudit(client: DbClient, context: ServiceContext, entry: AuditEntry) {
  await client.auditLog.create({
    data: {
      actorId: context.actor?.id ?? null,
      actorName: entry.actorName ?? context.actor?.name ?? "システム",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      entityLabel: (entry.entityLabel ?? "").slice(0, 254),
      summary: entry.summary.slice(0, 500),
      changes: entry.changes && Object.keys(entry.changes).length > 0 ? entry.changes : undefined,
      ipAddress: context.ipAddress?.slice(0, 64) ?? null,
      userAgent: context.userAgent?.slice(0, 500) ?? null,
      occurredAt: context.now,
    },
  });
}
