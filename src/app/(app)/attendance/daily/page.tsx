import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AttendanceNav } from "@/features/attendance/attendance-nav";
import { clockTime } from "@/features/attendance/columns";
import { CorrectDayButton } from "@/features/attendance/correction-actions";
import { listDailyAttendance } from "@/features/attendance/queries";
import {
  ATTENDANCE_TYPE_LABELS,
  ATTENDANCE_TYPE_TONES,
  DAY_STATE_LABELS,
  dailyListSchema,
} from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { hoursText } from "@/features/schedules/schedule";
import { getCompanySetting } from "@/features/settings/service";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { businessToday, formatMinutes } from "@/lib/format";
import { listHref } from "@/lib/list-href";
import { addCalendarDays, weekdayLabel } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "日ごとの勤怠" };

const PATH = "/attendance/daily";
const minutesCell = (minutes: number) => (minutes > 0 ? formatMinutes(minutes) : "–");

export default async function DailyAttendancePage({ searchParams }: PageProps<"/attendance/daily">) {
  const user = await requirePermission("attendance.view");
  const params = dailyListSchema.parse(await searchParams);
  const [rows, departments, setting] = await Promise.all([
    listDailyAttendance(params),
    listDepartments(),
    getCompanySetting(),
  ]);
  const { date } = params;
  const today = businessToday();
  const standardHours = {
    startTime: setting.workStartTime,
    endTime: setting.workEndTime,
    breakMinutes: setting.breakMinutes,
  };
  const step = (days: 1 | -1) => {
    const target = addCalendarDays(date, days);
    return (
      <Button variant="outline" size="icon-sm" asChild>
        <Link href={listHref(PATH, params, { date: target })} aria-label={days < 0 ? "前の日" : "次の日"}>
          {days < 0 ? <ChevronLeft /> : <ChevronRight />}
        </Link>
      </Button>
    );
  };
  const present = rows.filter((row) => row.record?.clockInAt).length;
  const scheduled = rows.filter((row) => row.schedule.hours).length;

  return (
    <>
      <PageHeader
        title="日ごとの勤怠"
        description="1日分の予定と実績を、全員分まとめて確認します。"
        trail={[{ label: "勤怠", href: "/attendance" }]}
        actions={
          <>
            <nav aria-label="対象の日" className="flex items-center gap-2">
              {step(-1)}
              <span className="min-w-32 text-center font-bold tabular-nums">
                {date.replaceAll("-", "/")}({weekdayLabel(date)})
              </span>
              {step(1)}
              {date !== today && (
                <Button variant="ghost" size="sm" asChild>
                  <Link href={listHref(PATH, params, { date: today })}>今日</Link>
                </Button>
              )}
            </nav>
            <ExportButtons path={`${PATH}/export`} params={params} />
          </>
        }
      />
      <AttendanceNav current={PATH} />
      <FilterBar pathname={PATH} state={params} keep={[]}>
        <FilterField id="date" label="日付">
          <Input id="date" name="date" type="date" defaultValue={date} />
        </FilterField>
        <FilterField id="q" label="社員番号・氏名">
          <Input id="q" name="q" defaultValue={params.q} className="w-56" />
        </FilterField>
        <FilterField id="department" label="部署">
          <FilterSelect
            id="department"
            name="department"
            defaultValue={params.department}
            options={recordFilterOptions(departments)}
          />
        </FilterField>
        <FilterField id="state" label="状況">
          <FilterSelect id="state" name="state" defaultValue={params.state} options={filterOptionsOf(DAY_STATE_LABELS)} />
        </FilterField>
      </FilterBar>
      <TableCard
        className="rounded-t-none"
        title={`${rows.length}名(勤務の予定 ${scheduled}名 / 出勤 ${present}名)`}
        rows={rows}
        rowKey={(row) => row.employee.id}
        empty="条件に一致する社員はいません。"
        columns={[
          { label: "社員番号", value: (row) => row.employee.code },
          {
            label: "氏名",
            value: (row) => (
              <PrimaryLink href={`/attendance/${row.employee.id}?month=${date.slice(0, 7)}`}>{row.employee.name}</PrimaryLink>
            ),
          },
          { label: "部署", value: (row) => row.employee.department.name },
          {
            label: "予定",
            value: ({ schedule }) => (
              <span className="text-muted-foreground tabular-nums">
                {schedule.hours ? hoursText(schedule.hours) : schedule.isWorking ? "–" : "休み"}
                {schedule.patternName && <span className="block text-xs">{schedule.patternName}</span>}
              </span>
            ),
          },
          {
            label: "区分",
            value: (row) =>
              row.record ? (
                <StatusBadge tone={ATTENDANCE_TYPE_TONES[row.record.type]}>
                  {ATTENDANCE_TYPE_LABELS[row.record.type]}
                </StatusBadge>
              ) : row.isMissing ? (
                <StatusBadge tone="warning">記録なし</StatusBadge>
              ) : (
                "–"
              ),
          },
          { label: "出勤", align: "right", value: (row) => clockTime(date, row.record?.clockInAt ?? null) || "–" },
          {
            label: "退勤",
            align: "right",
            value: (row) =>
              row.record?.clockInAt && row.isMissing ? (
                <StatusBadge tone="warning">退勤もれ</StatusBadge>
              ) : (
                clockTime(date, row.record?.clockOutAt ?? null) || "–"
              ),
          },
          {
            label: "休憩",
            align: "right",
            value: ({ record }) =>
              record?.clockOutAt
                ? formatMinutes(record.breakMinutes)
                : record?.breaks.some((rest) => !rest.endedAt)
                  ? "休憩中"
                  : "–",
          },
          { label: "勤務時間", align: "right", value: (row) => minutesCell(row.totals.workedMinutes) },
          {
            label: "残業・休日",
            align: "right",
            value: (row) => minutesCell(row.totals.overtimeMinutes + row.totals.holidayMinutes),
          },
          {
            label: "遅刻・早退",
            align: "right",
            value: ({ totals }) =>
              totals.lateMinutes + totals.earlyMinutes > 0 ? (
                <span className="font-bold text-warning">
                  {[
                    totals.lateCount > 0 && `遅刻${totals.lateMinutes}分`,
                    totals.earlyCount > 0 && `早退${totals.earlyMinutes}分`,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </span>
              ) : (
                "–"
              ),
          },
          {
            label: "備考",
            className: "max-w-52 truncate",
            value: (row) => row.record?.notes || row.schedule.notes || "–",
          },
          user.permissions.has("attendance.edit") && {
            label: "操作",
            align: "action",
            value: (row) =>
              row.correction ? (
                <StatusBadge tone="warning">修正の承認待ち</StatusBadge>
              ) : (
                row.monthStatus === "OPEN" &&
                date <= today &&
                (user.isAdmin || row.employee.id !== user.employeeId) && (
                  <CorrectDayButton employee={row.employee} day={row} standardHours={standardHours} isDirect />
                )
              ),
          },
        ]}
      />
    </>
  );
}
