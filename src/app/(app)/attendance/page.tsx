import type { Metadata } from "next";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { MonthNav } from "@/components/common/month-nav";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge, type StatusTone } from "@/components/common/status-badge";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { AttendanceNav } from "@/features/attendance/attendance-nav";
import { sumTotals } from "@/features/attendance/calc";
import { AttendanceMonthBadge } from "@/features/attendance/month-view";
import { type MonthlyAttendance, listMonthlyAttendance } from "@/features/attendance/queries";
import {
  ATTENDANCE_MONTH_STATUS,
  ATTENDANCE_TYPE_LABELS,
  attendanceListSchema,
  hasTimes,
} from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { statusFilterOptions } from "@/lib/fields";
import { businessToday, formatMinutes } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "勤怠" };

/** 今日の出勤の状況 */
function todayState(row: MonthlyAttendance, today: string): { label: string; tone: StatusTone } | null {
  const day = row.days.find(({ date }) => date === today);
  if (!day?.isEmployed) return null;
  if (!day.record) return day.schedule.hours ? { label: "未出勤", tone: "neutral" } : null;
  if (!hasTimes(day.record.type)) return { label: ATTENDANCE_TYPE_LABELS[day.record.type], tone: "info" };
  if (!day.record.clockInAt) return { label: ATTENDANCE_TYPE_LABELS[day.record.type], tone: "neutral" };
  if (day.record.clockOutAt) return { label: "退勤済", tone: "success" };
  return day.record.breaks.some((row) => !row.endedAt)
    ? { label: "休憩中", tone: "warning" }
    : { label: "出勤中", tone: "info" };
}

export default async function AttendancePage({ searchParams }: PageProps<"/attendance">) {
  await requirePermission("attendance.view");
  const params = attendanceListSchema.parse(await searchParams);
  const [rows, departments] = await Promise.all([listMonthlyAttendance(params), listDepartments()]);
  const today = businessToday();
  const isCurrentMonth = params.month === today.slice(0, 7);
  const total = sumTotals(rows.map((row) => row.totals));
  const missingCount = (row: MonthlyAttendance) => row.missingDates.filter((date) => date < today).length;
  const pending = rows.filter((row) => row.status === "PENDING").length;

  return (
    <>
      <PageHeader
        title="勤怠"
        description="社員の勤務時間と休暇を月ごとに集計し、承認します。"
        trail={[{ label: "人事・勤怠" }]}
        actions={
          <>
            <MonthNav path="/attendance" month={params.month} params={params} />
            <ExportButtons path="/attendance/export" params={params} />
          </>
        }
      />
      <AttendanceNav current="/attendance" />
      <FilterBar pathname="/attendance" state={params} keep={["month"]}>
        <FilterField id="q" label="社員番号・氏名">
          <Input id="q" name="q" defaultValue={params.q} className="w-56" />
        </FilterField>
        <FilterField id="department" label="部署">
          <FilterSelect
            id="department"
            name="department"
            defaultValue={params.department}
            options={[
              { value: "ALL", label: "すべて" },
              ...departments.map((row) => ({ value: row.id, label: row.name })),
            ]}
          />
        </FilterField>
        <FilterField id="status" label="状態">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={statusFilterOptions(ATTENDANCE_MONTH_STATUS)}
          />
        </FilterField>
      </FilterBar>
      <TableCard
        className="rounded-t-none"
        title={`${rows.length}名${pending > 0 ? `(承認待ち ${pending}名)` : ""}`}
        rows={rows}
        rowKey={(row) => row.employee.id}
        empty="条件に一致する社員はいません。"
        columns={[
          { label: "社員番号", value: (row) => row.employee.code },
          {
            label: "氏名",
            value: (row) => (
              <PrimaryLink href={`/attendance/${row.employee.id}?month=${params.month}`}>{row.employee.name}</PrimaryLink>
            ),
          },
          { label: "部署", value: (row) => row.employee.department.name },
          isCurrentMonth && {
            label: "今日",
            value: (row) => {
              const state = todayState(row, today);
              return state && <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
            },
          },
          { label: "出勤", align: "right", value: (row) => `${row.totals.workDays}日` },
          { label: "休暇", align: "right", value: (row) => `${row.totals.leaveDays}日` },
          { label: "欠勤", align: "right", value: (row) => `${row.totals.absenceDays}日` },
          { label: "遅刻", align: "right", value: (row) => `${row.totals.lateCount}回` },
          { label: "早退", align: "right", value: (row) => `${row.totals.earlyCount}回` },
          { label: "勤務時間", align: "right", value: (row) => formatMinutes(row.totals.workedMinutes) },
          { label: "残業", align: "right", value: (row) => formatMinutes(row.totals.overtimeMinutes) },
          { label: "休日勤務", align: "right", value: (row) => formatMinutes(row.totals.holidayMinutes) },
          { label: "深夜", align: "right", value: (row) => formatMinutes(row.totals.lateNightMinutes) },
          {
            label: "記録もれ",
            align: "right",
            value: (row) =>
              missingCount(row) > 0 ? <span className="font-bold text-[#805600]">{missingCount(row)}日</span> : "–",
          },
          { label: "状態", value: (row) => <AttendanceMonthBadge status={row.status} /> },
        ]}
        footer={
          <TableRow>
            <TableCell colSpan={isCurrentMonth ? 4 : 3}>合計</TableCell>
            {[
              `${total.workDays}日`,
              `${total.leaveDays}日`,
              `${total.absenceDays}日`,
              `${total.lateCount}回`,
              `${total.earlyCount}回`,
              formatMinutes(total.workedMinutes),
              formatMinutes(total.overtimeMinutes),
              formatMinutes(total.holidayMinutes),
              formatMinutes(total.lateNightMinutes),
            ].map((value, index) => (
              <TableCell key={index} className="text-right tabular-nums">
                {value}
              </TableCell>
            ))}
            <TableCell colSpan={2} />
          </TableRow>
        }
      />
    </>
  );
}
