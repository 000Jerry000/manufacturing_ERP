import { CalendarCog } from "lucide-react";
import Link from "next/link";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { ALIGN_CLASS, PINNED } from "@/components/common/table-layout";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ATTENDANCE_TYPE_LABELS } from "@/features/attendance/schema";
import { setShiftsAction } from "@/features/schedules/actions";
import type { ScheduleRow } from "@/features/schedules/queries";
import { hoursText } from "@/features/schedules/schedule";
import { SHIFT_DAY_LABELS, SHIFT_OFF, SHIFT_USUAL } from "@/features/schedules/schema";
import { optionsOf } from "@/lib/fields";
import { formatMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type WorkCalendar, weekdayLabel, weekdayOf } from "@/lib/work-calendar";

type Day = ScheduleRow["days"][number];
type PatternOption = { id: string; name: string; startTime: string; endTime: string; breakMinutes: number };

const LEAVE_MARKS: Partial<Record<NonNullable<Day["leave"]>, string>> = {
  PAID_LEAVE: "有",
  HALF_LEAVE: "半",
  SPECIAL_LEAVE: "特",
};

/** 会社の所定の勤務時間は「○」、勤務パターンは名前の 1 文字目で示す */
const markOf = (day: Day) =>
  day.leave ? (LEAVE_MARKS[day.leave] ?? "") : !day.isWorking ? "休" : day.patternName ? day.patternName.slice(0, 1) : day.hours ? "○" : "–";

const describeDay = (day: Day) =>
  [
    day.leave && ATTENDANCE_TYPE_LABELS[day.leave],
    day.isWorking ? [day.patternName, day.hours ? hoursText(day.hours) : "時間の定めなし"].filter(Boolean).join(" ") : "休み",
    day.notes,
  ]
    .filter(Boolean)
    .join(" / ");

const weekendClass = (date: string, isWorking: boolean) =>
  weekdayOf(date) === 0 || !isWorking ? "text-destructive" : undefined;

/** 社員を行、日付を列にした 1 か月分の予定 */
export function ScheduleGrid({ rows, dates, calendar, patterns, today, canEdit }: {
  rows: ScheduleRow[];
  dates: string[];
  calendar: WorkCalendar;
  patterns: PatternOption[];
  today: string;
  canEdit: boolean;
}) {
  return (
    <div className="rounded-lg border bg-card shadow-panel">
      <Table className="text-xs">
        <TableHeader>
          <TableRow>
            <TableHead className={cn(PINNED.cell, "min-w-32")}>社員</TableHead>
            {dates.map((date) => (
              <TableHead
                key={date}
                className={cn("h-auto min-w-6 px-0 py-1 text-center leading-tight", weekendClass(date, calendar.isWorking(date)), date === today && "bg-accent")}
              >
                <span className="block tabular-nums">{Number(date.slice(8))}</span>
                <span className="block text-[10px]">{weekdayLabel(date)}</span>
              </TableHead>
            ))}
            <TableHead className="text-right">予定</TableHead>
            {canEdit && <TableHead className={ALIGN_CLASS.action}>操作</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={dates.length + 3} className="py-10 text-center text-muted-foreground">
                条件に一致する社員はいません。
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className={PINNED.cell}>
                <Link href={`/attendance/${row.id}?month=${dates[0]!.slice(0, 7)}`} className="font-medium text-link hover:underline">
                  {row.name}
                </Link>
                <span className="block text-[11px] text-muted-foreground">{row.department.name}</span>
              </TableCell>
              {row.days.map((day) => (
                <TableCell
                  key={day.date}
                  title={day.isEmployed ? describeDay(day) : undefined}
                  className={cn(
                    "px-0 text-center",
                    day.date === today && "bg-accent/60",
                    !day.isWorking && "bg-muted/60 text-muted-foreground",
                    day.isShift && "font-bold text-primary",
                    day.leave && "bg-info-surface font-bold text-info",
                  )}
                >
                  {day.isEmployed && markOf(day)}
                </TableCell>
              ))}
              <TableCell className="text-right tabular-nums">
                {row.plannedDays > 0 ? (
                  <>
                    {row.plannedDays}日
                    <span className="block text-[11px] text-muted-foreground">{formatMinutes(row.plannedMinutes)}</span>
                  </>
                ) : (
                  "–"
                )}
              </TableCell>
              {canEdit && (
                <TableCell className={ALIGN_CLASS.action}>
                  <SetShiftsButton
                    target={{ value: row.id, label: row.name }}
                    patterns={patterns}
                    defaultDate={today.slice(0, 7) === dates[0]!.slice(0, 7) ? today : dates[0]!}
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type Target = { value: string; label: string };

/** 期間を決めて予定を登録する。target を省略すると、社員か部署を選ぶ */
export function SetShiftsButton({ target, targets = [], patterns, defaultDate }: {
  target?: Target;
  targets?: Target[];
  patterns: PatternOption[];
  defaultDate: string;
}) {
  const fields: ActionField[] = [
    ...(target
      ? []
      : [{ name: "target", label: "社員・部署", type: "select" as const, required: true, options: targets }]),
    { name: "from", label: "開始日", type: "date", required: true, defaultValue: defaultDate },
    { name: "to", label: "終了日", type: "date", required: true, defaultValue: defaultDate },
    {
      name: "pattern",
      label: "勤務",
      type: "select",
      required: true,
      options: [
        ...patterns.map((row) => ({ value: row.id, label: `${row.name}(${hoursText(row)})` })),
        { value: SHIFT_OFF, label: "休みにする" },
        { value: SHIFT_USUAL, label: "いつもの勤務に戻す" },
      ],
    },
    {
      name: "days",
      label: "対象の日",
      type: "select",
      required: true,
      defaultValue: "WORKING",
      options: optionsOf(SHIFT_DAY_LABELS),
      hint: "休業日に出勤する予定を登録するときは、「すべての日」を選びます",
    },
    { name: "notes", label: "備考" },
  ];
  return (
    <ActionButton
      action={setShiftsAction}
      input={target ? { target: target.value } : {}}
      size={target ? "sm" : undefined}
      variant={target ? "ghost" : "default"}
      success="勤務予定を登録しました"
      dialog={{
        title: target ? `${target.label}さんの勤務予定` : "勤務予定の登録",
        description: "期間中の予定をまとめて登録します。既に登録した予定は、新しい内容に置き換えます。",
        confirmLabel: "登録する",
        fields,
      }}
    >
      <CalendarCog />
      {target ? (
        <span>
          <span className="sr-only">{target.label}さんの予定を</span>変更
        </span>
      ) : (
        "予定を登録"
      )}
    </ActionButton>
  );
}
