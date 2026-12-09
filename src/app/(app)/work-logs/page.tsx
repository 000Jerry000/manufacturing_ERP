import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { ListTotals } from "@/components/common/list-totals";
import { StatusBadge } from "@/components/common/status-badge";
import { listDepartments } from "@/features/departments/service";
import { listActiveProcesses } from "@/features/processes/queries";
import { canChangeWork } from "@/features/work-logs/access";
import { workLogStatus } from "@/features/work-logs/columns";
import { getOwnEmployee, getRunningWork, listWorkLogs } from "@/features/work-logs/queries";
import { WORK_TYPE_LABELS, workLogListSchema } from "@/features/work-logs/schema";
import { periodText } from "@/features/work-logs/times";
import { efficiencyOf, hoursText } from "@/features/work-logs/summary";
import { CancelWorkButton, CurrentWork } from "@/features/work-logs/work-actions";
import { WorkLogNav } from "@/features/work-logs/work-log-nav";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatCount, formatDate, formatDecimal } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業実績" };

export default async function WorkLogsPage({ searchParams }: PageProps<"/work-logs">) {
  const user = await requirePermission("workLogs.view");
  const params = workLogListSchema.parse(await searchParams);
  const [{ total, minutes, standardMinutes, overtimeMinutes, rows }, processes, departments] = await Promise.all([
    listWorkLogs(params),
    listActiveProcesses(),
    listDepartments(),
  ]);
  const efficiency = efficiencyOf({ standard: toDecimal(standardMinutes), minutes });
  const canEdit = user.permissions.has("workLogs.edit");
  const own = await getOwnEmployee(user.id);

  return (
    <DataList
      title="作業実績"
      description="工程ごとの作業時間と出来高の記録です。製造原価の労務費と経費になります。"
      path="/work-logs"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${formatDate(row.workDate)} ${periodText(row)}`}
      create={canEdit && { href: "/work-logs/new", label: "実績を入力" }}
      empty="条件に一致する作業実績はありません。検索条件を変えてお試しください。"
      rowClassName={(row) => (row.cancelledAt ? "text-muted-foreground" : undefined)}
      filters={[
        { type: "text", name: "q", label: "社員・製造番号・製品" },
        {
          type: "select",
          name: "process",
          label: "工程",
          options: recordFilterOptions(processes.filter((row) => !row.isOutsourced)),
        },
        { type: "select", name: "department", label: "部署", options: recordFilterOptions(departments) },
        { type: "select", name: "type", label: "作業の種類", options: filterOptionsOf(WORK_TYPE_LABELS) },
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
        {
          label: "社員",
          value: (row) => (
            <>
              {row.employee.name}
              <span className="block text-xs text-muted-foreground">{row.department.name}</span>
            </>
          ),
        },
        {
          label: "状態",
          value: (row) => (
            <StatusBadge tone={row.cancelledAt ? "danger" : row.minutes === null ? "warning" : "success"}>
              {workLogStatus(row)}
            </StatusBadge>
          ),
        },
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
        {
          label: "工程",
          value: (row) => (
            <>
              {row.operation.process.name}
              <span className="block text-xs text-muted-foreground">{WORK_TYPE_LABELS[row.workType]}</span>
            </>
          ),
        },
        {
          label: "時間",
          sortKey: "minutes",
          align: "right",
          value: (row) => (row.minutes === null ? "–" : `${formatCount(row.minutes)}分`),
        },
        {
          label: "標準",
          align: "right",
          value: (row) => (row.minutes === null ? "–" : `${formatDecimal(row.standardMinutes)}分`),
        },
        {
          label: "時間外",
          sortKey: "overtimeMinutes",
          align: "right",
          value: (row) => (row.overtimeMinutes > 0 ? `${formatCount(row.overtimeMinutes)}分` : "–"),
        },
        { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
        {
          label: "不良",
          align: "right",
          value: (row) => (
            <>
              {formatDecimal(row.defectQuantity)}
              {row.defectCategory && (
                <span className="block text-xs text-muted-foreground">{row.defectCategory.name}</span>
              )}
            </>
          ),
        },
        { label: "備考", className: "max-w-48 truncate", value: (row) => row.cancelReason || row.notes || "–" },
        canEdit && {
          label: "操作",
          align: "action",
          value: (row) => canChangeWork(row, user.permissions, own?.id) && <CancelWorkButton log={row} />,
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["作業時間(取消を除く)", hoursText(minutes)],
            ["標準", hoursText(standardMinutes)],
            ["能率", efficiency ? `${efficiency}%` : "–"],
            ["時間外", hoursText(overtimeMinutes)],
          ]}
        />
      }
    >
      <WorkLogNav current="/work-logs" />
      <CurrentWork log={canEdit ? await getRunningWork(user.id) : null} />
    </DataList>
  );
}
