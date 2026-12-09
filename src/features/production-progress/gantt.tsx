import Link from "next/link";
import { ProductionStatusBadge } from "@/features/production/production-status";
import { Timeline, type TimelineProps, gridStyle } from "@/features/production/schedule-chart";
import { actualBars } from "@/features/production-progress/gantt-bars";
import type { GanttOrder } from "@/features/production-progress/queries";
import { formatDate, formatDecimal, toIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const PLANNED = "border border-chart-1/60 bg-info-surface text-info";
const ACTUAL = "bg-sidebar-accent text-white";
const ACTUAL_LATE = "bg-destructive text-white";

/** 予定(上)と実績(下)を並べた日程。予定の日を過ぎた実績は、色を変える */
export function ProgressGantt({ orders, ...timeline }: TimelineProps & { orders: GanttOrder[] }) {
  const { dates, calendar, today } = timeline;
  const first = dates[0]!;
  const last = dates.at(-1)!;
  const columnOf = (isoDate: string) => dates.indexOf(isoDate < first ? first : isoDate > last ? last : isoDate) + 2;

  type Bar = { start: string; end: string; row: 1 | 2; label: string; title: string; color: string };
  const barStyle = (bar: Bar) => ({
    gridColumn: `${columnOf(bar.start)} / ${columnOf(bar.end) + 1}`,
    gridRow: bar.row,
  });
  const barsOf = (order: GanttOrder): Bar[] =>
    [
      ...order.operations.map((row) => ({
        start: row.plannedStart,
        end: row.plannedEnd,
        row: 1 as const,
        label: row.name,
        title: `${row.name}の予定: ${row.plannedStart}〜${row.plannedEnd}`,
        color: PLANNED,
      })),
      ...actualBars(order.operations, today).map((bar) => ({
        ...bar,
        row: 2 as const,
        color: bar.isLate ? ACTUAL_LATE : ACTUAL,
      })),
    ].filter((bar) => bar.end >= first && bar.start <= last);

  return (
    <>
      <Timeline {...timeline} label="製造番号・製品">
        {orders.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">この期間の製造指示はありません。</p>
        )}
        {orders.map((order) => {
          const dueDate = toIsoDate(order.dueDate);
          return (
            <div
              key={order.id}
              className="relative grid grid-rows-[auto_auto] border-b last:border-b-0"
              style={gridStyle(dates)}
            >
              <div
                className="sticky left-0 z-10 border-r bg-card px-3 py-2"
                style={{ gridColumn: 1, gridRow: "1 / span 2" }}
              >
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <Link href={`/production-orders/${order.id}`} className="font-medium text-link hover:underline">
                    {order.number}
                  </Link>
                  <ProductionStatusBadge status={order.status} />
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
                  style={{ gridColumn: index + 2, gridRow: "1 / span 2" }}
                  className={cn(
                    "border-r last:border-r-0",
                    !calendar.isWorking(date) && "bg-muted/70",
                    date === today && "bg-accent/60",
                    date === dueDate && "border-r-2 border-r-destructive",
                  )}
                />
              ))}
              {barsOf(order).map((bar) => (
                <div
                  key={`${bar.row}-${bar.title}`}
                  title={bar.title}
                  style={barStyle(bar)}
                  className={cn(
                    "mx-px truncate rounded px-1 text-center text-[11px] leading-5",
                    bar.row === 1 ? "mt-1.5 mb-0.5 self-end" : "mt-0.5 mb-1.5 self-start",
                    bar.color,
                  )}
                >
                  {bar.label}
                </div>
              ))}
            </div>
          );
        })}
      </Timeline>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {[
          ["予定(上の段)", PLANNED],
          ["実績(下の段)", ACTUAL],
          ["予定の日を過ぎた実績", ACTUAL_LATE],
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
