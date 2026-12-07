import { listAuditLogsForExport } from "@/features/audit-logs/queries";
import { auditLogListSchema } from "@/features/audit-logs/schema";
import { AUDIT_ACTION_LABELS, type AuditChanges, auditEntityLabel } from "@/lib/audit";
import { formatDateTimeSeconds } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("auditLogs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "auditLog",
    title: "監査ログ",
    rows: await listAuditLogsForExport(auditLogListSchema.parse(searchParamsOf(request))),
    columns: [
      ["日時", (row) => formatDateTimeSeconds(row.occurredAt)],
      ["操作者", (row) => row.actorName],
      ["操作", (row) => AUDIT_ACTION_LABELS[row.action]],
      ["対象の種類", (row) => auditEntityLabel(row.entityType)],
      ["対象", (row) => row.entityLabel],
      ["内容", (row) => row.summary],
      [
        "変更内容",
        (row) =>
          Object.entries((row.changes ?? {}) as AuditChanges)
            .map(([label, { before, after }]) => `${label}: ${before || "(空欄)"} → ${after || "(空欄)"}`)
            .join("\n"),
      ],
      ["IPアドレス", (row) => row.ipAddress ?? ""],
    ],
  }),
);
