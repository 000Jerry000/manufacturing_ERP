import { listAuditLogsForExport } from "@/features/audit-logs/queries";
import { auditLogListSchema } from "@/features/audit-logs/schema";
import { AUDIT_ACTION_LABELS, type AuditChanges, auditEntityLabel } from "@/lib/audit";
import { csvResponse, toCsv } from "@/lib/csv";
import { businessToday, formatDateTimeSeconds } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { writeAudit } from "@/server/audit";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";

export const GET = authorizedRoute("auditLogs.view", async (context, request) => {
  const rows = await listAuditLogsForExport(auditLogListSchema.parse(searchParamsOf(request)));
  await writeAudit(db, context, {
    action: "EXPORT",
    entityType: "auditLog",
    summary: `監査ログをCSV出力しました(${rows.length}件)`,
  });
  return csvResponse(
    `監査ログ_${businessToday()}.csv`,
    toCsv(
      ["日時", "操作者", "操作", "対象の種類", "対象", "内容", "変更内容", "IPアドレス"],
      rows.map((row) => [
        formatDateTimeSeconds(row.occurredAt),
        row.actorName,
        AUDIT_ACTION_LABELS[row.action],
        auditEntityLabel(row.entityType),
        row.entityLabel,
        row.summary,
        Object.entries((row.changes ?? {}) as AuditChanges)
          .map(([label, { before, after }]) => `${label}: ${before || "(空欄)"} → ${after || "(空欄)"}`)
          .join("\n"),
        row.ipAddress,
      ]),
    ),
  );
});
