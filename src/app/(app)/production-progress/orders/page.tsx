import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ProgressBar } from "@/components/common/progress-bar";
import { loadCalendar } from "@/features/calendar/service";
import { listDepartments } from "@/features/departments/service";
import { DelayBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { ProcessSteps } from "@/features/production-progress/process-steps";
import { ProgressNav } from "@/features/production-progress/progress-nav";
import { listProgress } from "@/features/production-progress/queries";
import { PROGRESS_FILTERS, progressListSchema } from "@/features/production-progress/schema";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "製造指示ごとの進み具合" };

export default async function ProgressOrdersPage({ searchParams }: PageProps<"/production-progress/orders">) {
  await requirePermission("productionOrders.view");
  const params = progressListSchema.parse(await searchParams);
  const [{ total, rows }, departments] = await Promise.all([
    listProgress(params, businessToday(), await loadCalendar(db)),
    listDepartments(),
  ]);

  return (
    <DataList
      title="製造指示ごとの進み具合"
      description="発行した製造指示の、工程ごとの進み具合を、予定と比べて確認します。"
      trail={[{ label: "生産進捗", href: "/production-progress" }]}
      path="/production-progress/orders"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      empty="条件に一致する製造指示はありません。製造指示を発行すると、ここに表示されます。"
      filters={[
        { type: "text", name: "q", label: "製造番号・製品・得意先" },
        { type: "select", name: "state", label: "進み具合", options: optionsOf(PROGRESS_FILTERS) },
        {
          type: "select",
          name: "department",
          label: "担当部署",
          options: [{ value: "ALL", label: "すべて" }, ...departments.map((row) => ({ value: row.id, label: row.name }))],
        },
      ]}
      columns={[
        {
          label: "製造番号",
          sortKey: "number",
          value: (row) => (
            <>
              <span className="inline-flex items-center gap-2">
                <PrimaryLink href={`/production-orders/${row.id}`}>{row.number}</PrimaryLink>
                <PriorityBadge priority={row.priority} />
              </span>
              <span className="block max-w-52 truncate text-xs" title={row.item.name}>
                {row.item.name}
              </span>
              <span className="block text-xs text-muted-foreground tabular-nums">
                {formatDecimal(row.quantity)}
                {row.item.unit}
              </span>
            </>
          ),
        },
        {
          label: "状態",
          value: (row) => (
            <>
              <ProductionStatusBadge status={row.status} />
              <span className="mt-0.5 block text-xs text-muted-foreground">{row.department?.name}</span>
            </>
          ),
        },
        {
          label: "必要日",
          sortKey: "dueDate",
          value: (row) => (
            <>
              {formatDate(row.dueDate)}
              <span className="mt-0.5 block">
                <DelayBadge delay={row.delay} />
              </span>
            </>
          ),
        },
        {
          label: "予定との差",
          sortKey: "gap",
          value: (row) => (
            <>
              <ProgressBar value={row.actual} max={100} label={`${row.number}の実績`} text={`実績 ${row.actual}%`} />
              <span className="block text-xs text-muted-foreground tabular-nums">
                予定 {row.planned}%
                <span className={cn("ml-2", row.gap < 0 && "font-bold text-destructive")}>
                  {row.gap > 0 ? `+${row.gap}` : row.gap}
                </span>
              </span>
            </>
          ),
        },
        { label: "工程(処理した数)", className: "min-w-96 whitespace-normal", value: (row) => <ProcessSteps order={row} /> },
      ]}
    >
      <ProgressNav current="/production-progress/orders" department={params.department} />
    </DataList>
  );
}
