import Link from "next/link";
import type { ReactNode } from "react";
import { assessDelay } from "@/features/production/delay";
import { DelayBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import type { ProcessLoad, ProductionOrderRow } from "@/features/production/queries";
import { formatDate, formatDecimal, toIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type WorkCalendar, weekdayOf } from "@/lib/work-calendar";

export type TimelineProps = { dates: string[]; calendar: WorkCalendar; today: string };

/** 見出し列の幅(--label-width)は Timeline で決める。狭い画面では日付の列を優先する */
export const gridStyle = (dates: string[]) => ({
  gridTemplateColumns: `var(--label-width) repeat(${dates.length}, minmax(1.75rem, 1fr))`,
});

const monthDay = (isoDate: string) => `${Number(isoDate.slice(5, 7))}/${Number(isoDate.slice(8))}`;

/** 日付を横に並べた枠。日程、負荷、予定と実績の比較で使う */
export function Timeline({ dates, calendar, today, label, children }: TimelineProps & { label: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card shadow-panel">
      <div className="min-w-[58rem] text-xs [--label-width:11rem] sm:min-w-[64rem] sm:[--label-width:17rem]">
        <div className="sticky top-0 grid border-b bg-muted" style={gridStyle(dates)}>
          <div className="sticky left-0 z-10 border-r bg-muted px-3 py-2 font-medium">{label}</div>
          {dates.map((date, index) => (
            <div
              key={date}
              className={cn(
                "border-r py-1 text-center leading-tight tabular-nums last:border-r-0",
                !calendar.isWorking(date) && "text-muted-foreground",
                date === today && "bg-primary font-bold text-primary-foreground",
              )}
            >
              {/* 列が狭いため、月は期間の初めと月の変わり目だけに表示する */}
              <span className="block">
                {index === 0 || date.endsWith("-01") ? monthDay(date) : Number(date.slice(8))}
              </span>
              <span className="block text-[10px]">{"日月火水木金土"[weekdayOf(date)]}</span>
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

const BAR_COLORS = {
  PLANNED: "border border-dashed border-chart-1/70 bg-info-surface text-info",
  RELEASED: "bg-chart-1 text-white",
  IN_PROGRESS: "bg-sidebar-accent text-white",
  INSPECTION: "bg-sidebar-accent text-white",
} as const;

/** 計画と製造指示の日程。1 本の帯が 1 つの工程を表す */
export function ScheduleChart({ orders, ...timeline }: TimelineProps & { orders: ProductionOrderRow[] }) {
  const { dates, calendar, today } = timeline;
  const first = dates[0]!;
  const last = dates.at(-1)!;
  const columnOf = (isoDate: string) =>
    dates.indexOf(isoDate < first ? first : isoDate > last ? last : isoDate) + 2;

  return (
    <>
      <Timeline {...timeline} label="製造番号・製品">
        {orders.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            この期間の生産計画はありません。「受注の手配」から計画を作成してください。
          </p>
        )}
        {orders.map((order) => {
          const dueDate = toIsoDate(order.dueDate);
          return (
            <div key={order.id} className="relative grid border-b last:border-b-0" style={gridStyle(dates)}>
              <div className="sticky left-0 z-10 row-start-1 border-r bg-card px-3 py-2" style={{ gridColumn: 1 }}>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <Link href={`/production-orders/${order.id}`} className="font-medium text-link hover:underline">
                    {order.number}
                  </Link>
                  <ProductionStatusBadge status={order.status} />
                  <PriorityBadge priority={order.priority} />
                  <DelayBadge delay={assessDelay(order, today, calendar)} />
                </div>
                <p className="mt-1 truncate" title={order.item.name}>
                  {order.item.name}
                </p>
                <p className="truncate text-muted-foreground tabular-nums">
                  {formatDecimal(order.quantity)}
                  {order.item.unit} / 必要日 {formatDate(order.dueDate).slice(5)}
                </p>
              </div>
              {dates.map((date, index) => (
                <div
                  key={date}
                  style={{ gridColumn: index + 2 }}
                  className={cn(
                    "row-start-1 border-r last:border-r-0",
                    !calendar.isWorking(date) && "bg-muted/70",
                    date === today && "bg-accent/60",
                    date === dueDate && "border-r-2 border-r-destructive",
                  )}
                />
              ))}
              {order.operations.map((operation) => {
                const start = toIsoDate(operation.plannedStart);
                const end = toIsoDate(operation.plannedEnd);
                if (end < first || start > last) return null;
                const isDone = operation.status === "COMPLETED";
                return (
                  <div
                    key={operation.id}
                    title={`${operation.process.name}: ${start}〜${end}${isDone ? "(完了)" : ""}`}
                    style={{ gridColumn: `${columnOf(start)} / ${columnOf(end) + 1}` }}
                    className={cn(
                      "row-start-1 mx-px self-center truncate rounded px-1 py-1.5 text-center text-[11px]",
                      isDone
                        ? "bg-neutral-border text-neutral"
                        : BAR_COLORS[order.status as keyof typeof BAR_COLORS],
                      operation.isOutsourced && !isDone && "bg-warning text-white",
                    )}
                  >
                    {operation.process.name}
                  </div>
                );
              })}
            </div>
          );
        })}
      </Timeline>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {[
          ["計画", BAR_COLORS.PLANNED],
          ["指示済", BAR_COLORS.RELEASED],
          ["製造中", BAR_COLORS.IN_PROGRESS],
          ["外注", "bg-warning"],
          ["完了した工程", "bg-neutral-border"],
        ].map(([label, color]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span className={cn("h-3 w-5 rounded", color)} aria-hidden />
            {label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="h-3 border-r-2 border-destructive" aria-hidden />
          完成が必要な日
        </li>
      </ul>
    </>
  );
}

/** 工程ごとの負荷率。能力を超える日を強調する */
export function LoadChart({ loads, ...timeline }: TimelineProps & { loads: ProcessLoad[] }) {
  const { dates, calendar } = timeline;
  return (
    <Timeline {...timeline} label="工程(1日の能力に対する予定時間の割合)">
      {loads.map((load) => (
        <div key={load.id} className="grid border-b last:border-b-0" style={gridStyle(dates)}>
          <div className="sticky left-0 z-10 flex justify-between border-r bg-card px-3 py-2">
            <span>{load.name}</span>
            <span className="text-muted-foreground tabular-nums">{load.dailyCapacityMinutes}分/日</span>
          </div>
          {dates.map((date) => {
            const minutes = load.minutes.get(date) ?? 0;
            const percent = Math.round((minutes / load.dailyCapacityMinutes) * 100);
            return (
              <div
                key={date}
                title={minutes > 0 ? `${load.name} ${date}: ${Math.round(minutes)}分(${percent}%)` : undefined}
                className={cn(
                  "border-r py-2 text-center tabular-nums last:border-r-0",
                  !calendar.isWorking(date) && "bg-muted/70",
                  percent > 0 && "bg-chart-1/12",
                  percent > 60 && "bg-chart-1/30",
                  percent > 100 && "bg-danger-surface font-bold text-danger",
                )}
              >
                {percent > 0 && percent}
              </div>
            );
          })}
        </div>
      ))}
    </Timeline>
  );
}
