import type { Metadata } from "next";
import Link from "next/link";
import { DataList } from "@/components/common/data-list";
import { ActionBadge } from "@/features/audit-logs/action-badge";
import { AuditChangesDialog } from "@/features/audit-logs/audit-changes-dialog";
import { changesOf } from "@/features/audit-logs/columns";
import { findDeletedTargets, listAuditActors, listAuditLogs } from "@/features/audit-logs/queries";
import { NO_ACTOR, auditLogListSchema, entitiesOf } from "@/features/audit-logs/schema";
import { auditTargetHref } from "@/features/audit-logs/targets";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITIES,
  AUDIT_MODULES,
  auditEntityLabel,
  auditModuleLabel,
} from "@/lib/audit";
import { formatDateTimeSeconds } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "監査ログ" };

const ALL = { value: "ALL", label: "すべて" };

export default async function AuditLogsPage({ searchParams }: PageProps<"/audit-logs">) {
  const { permissions } = await requirePermission("auditLogs.view");
  const params = auditLogListSchema.parse(await searchParams);
  const [{ total, rows }, actors] = await Promise.all([listAuditLogs(params), listAuditActors()]);
  const deleted = await findDeletedTargets(rows);

  return (
    <DataList
      title="監査ログ"
      description="ログインとデータの変更の記録です。だれが、いつ、何を、どのように変えたかを確認できます。記録の変更・削除はできません。"
      trail={[{ label: "システム管理" }]}
      path="/audit-logs"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      empty="条件に一致する記録はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "date", name: "from", label: "開始日" },
        { type: "date", name: "to", label: "終了日" },
        {
          type: "select",
          name: "user",
          label: "利用者",
          options: [
            ALL,
            ...actors.map((actor) => ({ value: actor.id, label: `${actor.name}(${actor.email})` })),
            { value: NO_ACTOR, label: "利用者以外(システム、未ログイン)" },
          ],
        },
        {
          type: "select",
          name: "module",
          label: "業務",
          options: [ALL, ...Object.entries(AUDIT_MODULES).map(([value, { label }]) => ({ value, label }))],
        },
        {
          type: "select",
          name: "entity",
          label: "対象の種類",
          options: [ALL, ...entitiesOf(params.module).map((value) => ({ value, label: AUDIT_ENTITIES[value] }))],
        },
        {
          type: "select",
          name: "action",
          label: "操作",
          options: [ALL, ...Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => ({ value, label }))],
        },
        { type: "text", name: "q", label: "対象・内容・記録のID" },
      ]}
      columns={[
        {
          label: "日時",
          sortKey: "occurredAt",
          value: (row) => formatDateTimeSeconds(row.occurredAt),
          className: "tabular-nums",
        },
        { label: "利用者", value: (row) => row.actorName },
        { label: "業務", value: (row) => auditModuleLabel(row.entityType) },
        { label: "操作", value: (row) => <ActionBadge action={row.action} /> },
        {
          label: "対象",
          value: (row) => {
            const isDeleted = deleted.has(`${row.entityType}:${row.entityId}`);
            const href = isDeleted ? null : auditTargetHref(row, permissions);
            return (
              <>
                <span className="block text-xs text-muted-foreground">
                  {auditEntityLabel(row.entityType)}
                  {isDeleted && "(削除済み)"}
                </span>
                {href ? (
                  <Link href={href} className="text-primary hover:underline">
                    {row.entityLabel || "開く"}
                  </Link>
                ) : (
                  row.entityLabel
                )}
              </>
            );
          },
          className: "min-w-44 whitespace-normal",
        },
        { label: "内容", value: (row) => row.summary, className: "min-w-64 whitespace-normal" },
        {
          label: "変更の前後",
          value: (row) => (
            <AuditChangesDialog
              summary={row.summary}
              changes={changesOf(row)}
              facts={[
                { label: "日時", value: formatDateTimeSeconds(row.occurredAt) },
                { label: "利用者", value: row.actorName },
                { label: "操作", value: AUDIT_ACTION_LABELS[row.action] },
                { label: "対象の種類", value: auditEntityLabel(row.entityType) },
                { label: "対象", value: row.entityLabel },
                { label: "記録のID", value: row.entityId ?? "" },
                { label: "IPアドレス", value: row.ipAddress ?? "" },
                { label: "ブラウザー", value: row.userAgent ?? "" },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
