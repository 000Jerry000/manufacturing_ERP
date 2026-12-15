import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { bulkActivation } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { canViewProcessRate } from "@/features/items/access";
import { resumeProcessesAction, stopProcessesAction } from "@/features/processes/actions";
import { listProcesses } from "@/features/processes/queries";
import { processListSchema } from "@/features/processes/schema";
import { formatCount, formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程マスタ" };

export default async function ProcessMasterPage({ searchParams }: PageProps<"/process-master">) {
  const { permissions } = await requirePermission("processes.view");
  const params = processListSchema.parse(await searchParams);
  const { total, rows } = await listProcesses(params);
  const canEdit = permissions.has("processes.edit");
  const showRate = canViewProcessRate(permissions);

  return (
    <DataList
      title="工程マスタ"
      description="製造に使う工程と、原価計算に使う時間単価、1日の能力を管理します。"
      path="/process-master"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.code} ${row.name}`}
      bulkActions={bulkActivation(canEdit, {
        stop: stopProcessesAction,
        resume: resumeProcessesAction,
      })}
      create={canEdit && { href: "/process-master/new", label: "工程を登録" }}
      empty="条件に一致する工程はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・工程名" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "active", label: "使用中" },
            { value: "inactive", label: "使用停止" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.code },
        {
          label: "工程名",
          value: (row) =>
            canEdit ? <PrimaryLink href={`/process-master/${row.id}/edit`}>{row.name}</PrimaryLink> : row.name,
        },
        {
          label: "状態",
          value: (row) => <ActiveBadge isActive={row.isActive} activeLabel="使用中" inactiveLabel="使用停止" />,
        },
        { label: "区分", value: (row) => (row.isOutsourced ? "外注" : "社内") },
        { label: "標準の外注先", value: (row) => row.supplier?.name ?? "–" },
        showRate && {
          label: "見積単価(円/時)",
          align: "right",
          value: (row) => (row.isOutsourced ? "–" : formatDecimal(row.quoteRate)),
        },
        showRate && {
          label: "労務費(円/時)",
          align: "right",
          value: (row) => (row.isOutsourced ? "–" : formatDecimal(row.rates[0]?.laborRate ?? 0)),
        },
        showRate && {
          label: "経費(円/時)",
          align: "right",
          value: (row) => (row.isOutsourced ? "–" : formatDecimal(row.rates[0]?.overheadRate ?? 0)),
        },
        {
          label: "1日の能力",
          align: "right",
          value: (row) => (row.isOutsourced ? "–" : `${formatCount(row.dailyCapacityMinutes)}分`),
        },
        { label: "表示順", sortKey: "sortOrder", align: "right", value: (row) => row.sortOrder },
      ]}
    />
  );
}
