import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { removeCalendarDayAction, saveCalendarDaysAction } from "@/features/calendar/actions";
import { CALENDAR_TYPE_LABELS, calendarPageSchema } from "@/features/calendar/schema";
import { listCalendarDays } from "@/features/calendar/service";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { WorkCalendar, datesBetween, weekdayOf } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "稼働日カレンダー" };

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const { permissions } = await requirePermission("productionPlans.view");
  const thisYear = Number(businessToday().slice(0, 4));
  const requested = Number(calendarPageSchema.parse(await searchParams).year);
  const year = Number.isInteger(requested) && Math.abs(requested - thisYear) <= 20 ? requested : thisYear;
  const rows = await listCalendarDays(year);
  const calendar = new WorkCalendar(new Map(rows.map((row) => [toIsoDate(row.date), row.isWorking])));
  const names = new Map(rows.map((row) => [toIsoDate(row.date), row.name]));
  const canEdit = permissions.has("productionPlans.edit");

  return (
    <>
      <PageHeader
        title="稼働日カレンダー"
        description="土日は休みとして扱います。祝日や夏季休業、土曜の出勤日を登録すると、生産の日程計算に反映されます。"
        trail={[{ label: "マスタ管理" }]}
        actions={
          <>
            <Button variant="outline" size="icon" asChild>
              <Link href={`/calendar?year=${year - 1}`} aria-label="前の年">
                <ChevronLeft />
              </Link>
            </Button>
            <span className="px-1 font-bold tabular-nums">{year}年</span>
            <Button variant="outline" size="icon" asChild>
              <Link href={`/calendar?year=${year + 1}`} aria-label="次の年">
                <ChevronRight />
              </Link>
            </Button>
            {canEdit && (
              <ActionButton
                action={saveCalendarDaysAction}
                input={{}}
                variant="default"
                success="カレンダーに登録しました"
                dialog={{
                  title: "休業日・出勤日を登録",
                  description: "続けて休む場合は、終了日も入力してください。",
                  confirmLabel: "登録する",
                  fields: [
                    {
                      name: "type",
                      label: "区分",
                      type: "select",
                      required: true,
                      defaultValue: "HOLIDAY",
                      options: optionsOf(CALENDAR_TYPE_LABELS),
                    },
                    { name: "from", label: "開始日", type: "date", required: true },
                    { name: "to", label: "終了日", type: "date", hint: "1日だけの場合は空欄" },
                    { name: "name", label: "名称", required: true },
                  ],
                }}
              >
                <Plus />
                休業日・出勤日を登録
              </ActionButton>
            )}
          </>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_26rem]">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 12 }, (_, index) => (
            <MonthCard
              key={index}
              year={year}
              month={index + 1}
              calendar={calendar}
              nameOf={(date) => names.get(date)}
            />
          ))}
        </div>
        <TableCard
          title={`${year}年の登録(${rows.length}日)`}
          rows={rows}
          rowKey={(row) => toIsoDate(row.date)}
          empty="この年の休業日と出勤日は、まだ登録されていません。"
          columns={[
            {
              label: "日付",
              value: (row) => `${formatDate(row.date)}(${WEEKDAYS[weekdayOf(toIsoDate(row.date))]})`,
            },
            {
              label: "区分",
              value: (row) => (
                <StatusBadge tone={row.isWorking ? "info" : "neutral"}>
                  {row.isWorking ? "出勤日" : "休業日"}
                </StatusBadge>
              ),
            },
            { label: "名称", value: (row) => row.name },
            canEdit && {
              label: "",
              align: "right",
              value: (row) => (
                <ActionButton
                  action={removeCalendarDayAction}
                  input={{ date: toIsoDate(row.date) }}
                  variant="ghost"
                  size="icon-sm"
                  success="カレンダーから削除しました"
                >
                  <Trash2 aria-label={`${formatDate(row.date)}を削除`} />
                </ActionButton>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}

type MonthCardProps = {
  year: number;
  month: number;
  calendar: WorkCalendar;
  nameOf: (date: string) => string | undefined;
};

function MonthCard({ year, month, calendar, nameOf }: MonthCardProps) {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dates = datesBetween(`${prefix}-01`, `${prefix}-${lastDay}`);
  const workingDays = dates.filter((date) => calendar.isWorking(date)).length;
  return (
    <Card className="gap-2 py-3">
      <CardHeader className="flex items-baseline justify-between px-3">
        <CardTitle className="text-sm">{month}月</CardTitle>
        <span className="text-xs text-muted-foreground">稼働 {workingDays}日</span>
      </CardHeader>
      <CardContent className="grid grid-cols-7 gap-0.5 px-3 text-center text-xs tabular-nums">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday} className="text-muted-foreground">
            {weekday}
          </span>
        ))}
        {dates.map((date, index) => (
          <span
            key={date}
            title={nameOf(date)}
            style={index === 0 ? { gridColumnStart: weekdayOf(date) + 1 } : undefined}
            className={cn(
              "rounded py-1",
              !calendar.isWorking(date) && "bg-muted text-muted-foreground",
              nameOf(date) && (calendar.isWorking(date) ? "bg-accent font-bold" : "font-bold text-destructive"),
            )}
          >
            {index + 1}
          </span>
        ))}
      </CardContent>
    </Card>
  );
}
