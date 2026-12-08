import { AUDIT_LOG_COLUMNS } from "@/features/audit-logs/columns";
import { listAuditLogsForExport } from "@/features/audit-logs/queries";
import { auditLogListSchema } from "@/features/audit-logs/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("auditLogs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "auditLog",
    title: "監査ログ",
    columns: AUDIT_LOG_COLUMNS,
    rows: await listAuditLogsForExport(auditLogListSchema.parse(searchParamsOf(request))),
  }),
);
