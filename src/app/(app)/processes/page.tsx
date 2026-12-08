import { ClipboardPen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/common/data-table";
import { PrimaryLink } from "@/components/common/data-list";
import { DueDate } from "@/components/common/due-date";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { ProgressBar } from "@/components/common/progress-bar";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { BOARD_STATE, boardSchema, getProcessBoard } from "@/features/process-board/queries";
import { PriorityBadge } from "@/features/production/production-status";
import { workOrderNumber } from "@/features/production/schema";
import { getOwnEmployee, getRunningWork } from "@/features/work-logs/queries";
import { CompleteOperationButton, CurrentWork, StartWorkButton } from "@/features/work-logs/work-actions";
import { formatDecimal } from "@/lib/format";
import { listHref } from "@/lib/list-href";
import { toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程管理" };

const hours = (minutes: number) => (minutes / 60).toFixed(1);

export default async function ProcessesPage({ searchParams }: PageProps<"/processes">) {
  const user = await requirePermission("processes.view");
  const params = boardSchema.parse(await searchParams);
  const own = await getOwnEmployee(user.id);
  const { summaries, rows } = await getProcessBoard(params, own?.id);
  const canWork = user.permissions.has("workLogs.edit");
  const current = canWork ? await getRunningWork(user.id) : null;

  return (
    <>
      <PageHeader
        title="工程管理"
        description="製造指示の工程ごとに、作業の進み具合と遅れを確認します。"
        actions={
          <>
            <ExportButtons path="/processes/export" params={params} />
            {canWork && (
              <Button asChild>
                <Link href="/work-logs/new?from=processes">
                  <ClipboardPen />
                  実績を入力
                </Link>
              </Button>
            )}
          </>
        }
      />
      <CurrentWork log={current} />
      {/* スマートフォンでは、作業の一覧がすぐ見えるように、横に並べて指で送る */}
      <ul className="mb-4 grid gap-3 max-sm:-mx-4 max-sm:auto-cols-[13rem] max-sm:grid-flow-col max-sm:overflow-x-auto max-sm:px-4 max-sm:py-0.5 sm:grid-cols-2 lg:grid-cols-4">
        {summaries.map(({ process, ...summary }) => {
          const isSelected = params.process === process.id;
          return (
            <li key={process.id}>
              <Link
                href={listHref("/processes", params, { process: isSelected ? "ALL" : process.id })}
                aria-current={isSelected || undefined}
                className={cn(
                  "block h-full rounded-lg border bg-card shadow-panel px-4 py-3 text-sm hover:border-primary",
                  isSelected && "border-primary ring-1 ring-primary",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bold">{process.name}</span>
                  {summary.late > 0 && <StatusBadge tone="danger">遅れ {summary.late}</StatusBadge>}
                </span>
                <span className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
                  <span>残り {summary.count}件</span>
                  {process.isOutsourced ? (
                    <span>外注</span>
                  ) : (
                    <>
                      <span>作業中 {summary.running}件</span>
                      <span>着手できる {summary.ready}件</span>
                      <span>残り時間 {hours(summary.remainingMinutes)}時間</span>
                    </>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <FilterBar pathname="/processes" state={params} keep={[]}>
        <FilterField id="process" label="工程">
          <FilterSelect
            id="process"
            name="process"
            defaultValue={params.process}
            options={[
              { value: "ALL", label: "すべて" },
              ...summaries.map(({ process }) => ({ value: process.id, label: process.name })),
            ]}
          />
        </FilterField>
        <FilterField id="assignee" label="担当">
          <FilterSelect
            id="assignee"
            name="assignee"
            defaultValue={params.assignee}
            options={[
              { value: "ALL", label: "すべて" },
              { value: "MINE", label: "自分の担当" },
              { value: "NONE", label: "担当が決まっていない" },
            ]}
          />
        </FilterField>
        <FilterField id="state" label="状況">
          <FilterSelect
            id="state"
            name="state"
            defaultValue={params.state}
            options={[
              { value: "ALL", label: "すべて" },
              { value: "LATE", label: "予定より遅れている" },
              ...Object.entries(BOARD_STATE).map(([value, { label }]) => ({ value, label })),
            ]}
          />
        </FilterField>
      </FilterBar>
      <div className="overflow-hidden rounded-lg border bg-card shadow-panel">
        <DataTable
          rows={rows}
          rowKey={(row) => row.operation.id}
          empty="条件に一致する工程はありません。製造指示を発行すると、ここに表示されます。"
          columns={[
            {
              label: "製造番号・製品",
              value: ({ order }) => (
                <>
                  <span className="inline-flex items-center gap-2">
                    <PrimaryLink href={`/production-orders/${order.id}`}>{order.number}</PrimaryLink>
                    <PriorityBadge priority={order.priority} />
                  </span>
                  <span className="block max-w-56 truncate text-xs text-muted-foreground" title={order.item.name}>
                    {order.item.name}
                  </span>
                </>
              ),
            },
            {
              label: "工程",
              value: ({ order, operation }) => (
                <>
                  {operation.process.name}
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {workOrderNumber(order.number, operation.sequence)}
                  </span>
                </>
              ),
            },
            {
              label: "担当",
              value: ({ operation, running }) => (
                <>
                  {operation.isOutsourced
                    ? (operation.supplier?.name ?? "外注先未定")
                    : (operation.assignee?.name ?? "未設定")}
                  {running.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      作業中: {running.map((log) => log.employee.name).join("、")}
                    </span>
                  )}
                </>
              ),
            },
            {
              label: "完了予定",
              value: ({ operation, isLate }) => <DueDate date={operation.plannedEnd} isLate={isLate} />,
            },
            {
              label: "進み具合",
              value: ({ order, operation, remaining }) => (
                <>
                  <ProgressBar
                    value={toDecimal(operation.goodQuantity).add(toDecimal(operation.defectQuantity))}
                    max={order.quantity}
                    label={`${operation.process.name}の進み具合`}
                  />
                  <span className="block text-xs text-muted-foreground">
                    手元の未処理 {formatDecimal(remaining)}
                    {order.item.unit}
                  </span>
                </>
              ),
            },
            {
              label: "時間(実績/予定)",
              align: "right",
              value: ({ operation, spentMinutes }) =>
                operation.isOutsourced ? "–" : `${spentMinutes} / ${formatDecimal(operation.plannedMinutes)}分`,
            },
            {
              label: "状況",
              value: ({ state }) => <StatusBadge tone={BOARD_STATE[state].tone}>{BOARD_STATE[state].label}</StatusBadge>,
            },
            canWork && {
              label: "操作",
              align: "action",
              value: ({ order, operation, state }) => {
                if (operation.isOutsourced) return null;
                const label = `${order.number} ${operation.process.name}`;
                return (
                  <span className="inline-flex gap-1.5">
                    {state === "DONE" && operation.status === "IN_PROGRESS" ? (
                      <CompleteOperationButton operationId={operation.id} label={label} />
                    ) : (
                      !current && (
                        <StartWorkButton
                          operationId={operation.id}
                          label={label}
                          hasStarted={operation.status === "IN_PROGRESS"}
                          isReady={state === "READY" || state === "RUNNING"}
                        />
                      )
                    )}
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/work-logs/new?operation=${operation.id}&from=processes`}>実績入力</Link>
                    </Button>
                  </span>
                );
              },
            },
          ]}
        />
      </div>
    </>
  );
}
