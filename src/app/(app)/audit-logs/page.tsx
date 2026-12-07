import { Download } from "lucide-react";
import type { Metadata } from "next";
import { FilterSelect } from "@/components/common/filter-select";
import {
  EmptyRow,
  FilterBar,
  FilterField,
  Pagination,
  SortableHead,
  listHref,
} from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionBadge } from "@/features/audit-logs/action-badge";
import { AuditChangesDialog } from "@/features/audit-logs/audit-changes-dialog";
import { listAuditLogs } from "@/features/audit-logs/queries";
import { auditLogListSchema } from "@/features/audit-logs/schema";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITIES,
  type AuditChanges,
  auditEntityLabel,
} from "@/lib/audit";
import { formatDateTimeSeconds } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "監査ログ" };

const PATH = "/audit-logs";

const toOptions = (labels: Record<string, string>) => [
  { value: "ALL", label: "すべて" },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

export default async function AuditLogsPage({ searchParams }: PageProps<"/audit-logs">) {
  await requirePermission("auditLogs.view");
  const params = auditLogListSchema.parse(await searchParams);
  const { total, rows } = await listAuditLogs(params);

  return (
    <>
      <PageHeader
        title="監査ログ"
        description="ログインとデータ変更の記録です。記録の変更・削除はできません。"
        trail={[{ label: "システム管理" }]}
        actions={
          <Button variant="outline" asChild>
            <a href={listHref("/audit-logs/export", params)} download>
              <Download />
              CSV出力
            </a>
          </Button>
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="操作者・対象・内容">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-56" />
        </FilterField>
        <FilterField id="action" label="操作">
          <FilterSelect
            id="action"
            name="action"
            defaultValue={params.action}
            options={toOptions(AUDIT_ACTION_LABELS)}
          />
        </FilterField>
        <FilterField id="entity" label="対象の種類">
          <FilterSelect
            id="entity"
            name="entity"
            defaultValue={params.entity}
            options={toOptions(AUDIT_ENTITIES)}
          />
        </FilterField>
        <FilterField id="from" label="開始日">
          <Input id="from" name="from" type="date" defaultValue={params.from} className="w-38" />
        </FilterField>
        <FilterField id="to" label="終了日">
          <Input id="to" name="to" type="date" defaultValue={params.to} className="w-38" />
        </FilterField>
      </FilterBar>

      <div className="rounded-b-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead pathname={PATH} state={params} sortKey="occurredAt">
                日時
              </SortableHead>
              <TableHead>操作者</TableHead>
              <TableHead>操作</TableHead>
              <TableHead>対象の種類</TableHead>
              <TableHead>内容</TableHead>
              <TableHead>IPアドレス</TableHead>
              <TableHead>
                <span className="sr-only">変更内容</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={7}>条件に一致する記録はありません。検索条件を変えてお試しください。</EmptyRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="tabular-nums">{formatDateTimeSeconds(row.occurredAt)}</TableCell>
                <TableCell>{row.actorName}</TableCell>
                <TableCell>
                  <ActionBadge action={row.action} />
                </TableCell>
                <TableCell>{auditEntityLabel(row.entityType)}</TableCell>
                <TableCell className="min-w-64 whitespace-normal">{row.summary}</TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{row.ipAddress ?? "–"}</TableCell>
                <TableCell className="text-right">
                  {row.changes && (
                    <AuditChangesDialog summary={row.summary} changes={row.changes as AuditChanges} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination pathname={PATH} state={params} total={total} />
      </div>
    </>
  );
}
