import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { StatusBadge } from "@/components/common/status-badge";
import { listActiveProcesses } from "@/features/processes/queries";
import { canChangeWork } from "@/features/work-logs/access";
import { workLogStatus } from "@/features/work-logs/columns";
import { getOwnEmployee, getRunningWork, listWorkLogs } from "@/features/work-logs/queries";
import { DEFECT_TYPE_LABELS, WORK_TYPE_LABELS, workLogListSchema } from "@/features/work-logs/schema";
import { periodText } from "@/features/work-logs/times";
import { CancelWorkButton, CurrentWork } from "@/features/work-logs/work-actions";
import { formatCount, formatDate, formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業実績" };

export default async function WorkLogsPage({ searchParams }: PageProps<"/work-logs">) {
  const user = await requirePermission("workLogs.view");
  const params = workLogListSchema.parse(await searchParams);
  const { total, minutes, rows } = await listWorkLogs(params);
  const processes = await listActiveProcesses();
  const canEdit = user.permissions.has("workLogs.edit");
  const own = await getOwnEmployee(user.id);

  return (
    <DataList
      title="作業実績"
      description="工程ごとの作業時間と出来高の記録です。製造原価の労務費と経費になります。"
      trail={[{ label: "生産管理" }]}
      path="/work-logs"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      create={canEdit && { href: "/work-logs/new", label: "実績を入力" }}
      empty="条件に一致する作業実績はありません。検索条件を変えてお試しください。"
      rowClassName={(row) => (row.cancelledAt ? "text-muted-foreground" : undefined)}
      filters={[
        { type: "text", name: "q", label: "社員・製造番号・製品" },
        {
          type: "select",
          name: "process",
          label: "工程",
          options: [
            { value: "ALL", label: "すべて" },
            ...processes.filter((row) => !row.isOutsourced).map((row) => ({ value: row.id, label: row.name })),
          ],
        },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "ACTIVE", label: "取消を除く" },
            { value: "RUNNING", label: "作業中" },
            { value: "CANCELLED", label: "取消" },
            { value: "ALL", label: "すべて" },
          ],
        },
        { type: "date", name: "from", label: "作業日(から)" },
        { type: "date", name: "to", label: "作業日(まで)" },
      ]}
      columns={[
        {
          label: "作業日",
          sortKey: "workDate",
          value: (row) => (
            <>
              <PrimaryLink href={`/work-logs/${row.id}`}>{formatDate(row.workDate)}</PrimaryLink>
              <span className="block text-xs text-muted-foreground tabular-nums">{periodText(row)}</span>
            </>
          ),
        },
        { label: "社員", value: (row) => row.employee.name },
        {
          label: "製造番号",
          value: ({ operation: { productionOrder } }) => (
            <RelatedLink
              href={`/production-orders/${productionOrder.id}`}
              allowed={user.permissions.has("productionOrders.view")}
            >
              {productionOrder.number}
            </RelatedLink>
          ),
        },
        {
          label: "製品",
          className: "max-w-56 truncate",
          value: (row) => row.operation.productionOrder.item.name,
        },
        { label: "工程", value: (row) => row.operation.process.name },
        { label: "種類", value: (row) => WORK_TYPE_LABELS[row.workType] },
        {
          label: "時間",
          sortKey: "minutes",
          align: "right",
          value: (row) => (row.minutes === null ? "–" : `${formatCount(row.minutes)}分`),
        },
        { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
        {
          label: "不良",
          align: "right",
          value: (row) => (
            <>
              {formatDecimal(row.defectQuantity)}
              {row.defectType && (
                <span className="block text-xs text-muted-foreground">{DEFECT_TYPE_LABELS[row.defectType]}</span>
              )}
            </>
          ),
        },
        { label: "備考", className: "max-w-48 truncate", value: (row) => row.cancelReason || row.notes || "–" },
        {
          label: "状態",
          value: (row) => (
            <StatusBadge tone={row.cancelledAt ? "danger" : row.minutes === null ? "warning" : "success"}>
              {workLogStatus(row)}
            </StatusBadge>
          ),
        },
        canEdit && {
          label: "操作",
          value: (row) => canChangeWork(row, user.permissions, own?.id) && <CancelWorkButton log={row} />,
        },
      ]}
    >
      <CurrentWork log={canEdit ? await getRunningWork(user.id) : null} />
      <p className="mb-3 text-sm text-muted-foreground">
        表示条件に一致する作業時間: <strong className="text-foreground">{(minutes / 60).toFixed(1)}時間</strong>
        (取消を除く)
      </p>
    </DataList>
  );
}
