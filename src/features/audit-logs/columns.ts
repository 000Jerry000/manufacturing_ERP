import type { AuditLog } from "@/generated/prisma/client";
import {
  AUDIT_ACTION_LABELS,
  type AuditChanges,
  type Column,
  auditEntityLabel,
  auditModuleLabel,
} from "@/lib/audit";
import { formatDateTimeSeconds } from "@/lib/format";

export const changesOf = (row: Pick<AuditLog, "changes">) => (row.changes ?? {}) as AuditChanges;

/** 登録の変更前と削除の変更後は、どの項目も空なので、何も書かない */
function changesText(row: AuditLog, side: "before" | "after"): string {
  const entries = Object.entries(changesOf(row));
  if (entries.every(([, change]) => change[side] === "")) return "";
  return entries.map(([label, change]) => `${label}: ${change[side] || "(空欄)"}`).join("\n");
}

export const AUDIT_LOG_COLUMNS: readonly Column<AuditLog>[] = [
  ["日時", (row) => formatDateTimeSeconds(row.occurredAt)],
  ["利用者", (row) => row.actorName],
  ["業務", (row) => auditModuleLabel(row.entityType)],
  ["操作", (row) => AUDIT_ACTION_LABELS[row.action]],
  ["対象の種類", (row) => auditEntityLabel(row.entityType)],
  ["対象", (row) => row.entityLabel],
  ["記録のID", (row) => row.entityId ?? ""],
  ["内容", (row) => row.summary],
  ["変更前", (row) => changesText(row, "before")],
  ["変更後", (row) => changesText(row, "after")],
  ["IPアドレス", (row) => row.ipAddress ?? ""],
];
