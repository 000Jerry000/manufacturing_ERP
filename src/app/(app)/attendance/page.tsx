import { Check } from "lucide-react";
import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { MonthNav } from "@/components/common/month-nav";
import { StatusBadge, type StatusTone } from "@/components/common/status-badge";
import { approveAttendancesAction } from "@/features/attendance/actions";
import { AttendanceNav } from "@/features/attendance/attendance-nav";
import { sumTotals } from "@/features/attendance/calc";
import { AttendanceMonthBadge, canApproveAttendance } from "@/features/attendance/month-view";
import { type MonthlyAttendance, listMonthlyAttendance } from "@/features/attendance/queries";
import {
  ATTENDANCE_MONTH_STATUS,
  ATTENDANCE_TYPE_LABELS,
  attendanceListSchema,
  hasTimes,
} from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { recordFilterOptions, statusFilterOptions } from "@/lib/fields";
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
  const user = await requirePermission("attendance.view");
  const params = attendanceListSchema.parse(await searchParams);
  const [rows, departments] = await Promise.all([listMonthlyAttendance(params), listDepartments()]);
  const today = businessToday();
  const total = sumTotals(rows.map((row) => row.totals));
  const missingCount = (row: MonthlyAttendance) => row.missingDates.filter((date) => date < today).length;
  const pending = rows.filter((row) => row.status === "PENDING").length;
  const start = (params.page - 1) * params.size;

  return (
    <DataList
      title="勤怠"
      description="社員の勤務時間と休暇を月ごとに集計し、承認します。"
      path="/attendance"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => row.employee.id}
      rowName={(row) => `${row.employee.code} ${row.employee.name}`}
      empty="条件に一致する社員はいません。"
      actions={<MonthNav path="/attendance" month={params.month} params={params} />}
      filters={[
        { type: "month", name: "month", label: "対象の月" },
        { type: "text", name: "q", label: "社員番号・氏名" },
        { type: "select", name: "department", label: "部署", options: recordFilterOptions(departments) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(ATTENDANCE_MONTH_STATUS) },
      ]}
      summary={
        <ListTotals
          items={[
            pending > 0 && ["承認待ち", `${pending}名`],
            ["勤務時間", formatMinutes(total.workedMinutes)],
            ["残業", formatMinutes(total.overtimeMinutes)],
            ["休日勤務", formatMinutes(total.holidayMinutes)],
            ["深夜", formatMinutes(total.lateNightMinutes)],
          ]}
        />
      }
      bulkActions={[
        user.permissions.has("attendance.approve") && {
          label: "承認",
          icon: <Check />,
          action: approveAttendancesAction,
          description: "承認した月の勤怠は変更できなくなります。結果は、それぞれの社員に通知します。",
          target: (row) =>
            row.sheet?.status === "PENDING" && canApproveAttendance(row, user)
              ? { id: row.sheet.id, version: row.sheet.version }
              : null,
        },
      ]}
      columns={[
        { label: "社員番号", sortKey: "code", value: (row) => row.employee.code },
        {
          label: "氏名",
          value: (row) => (
            <PrimaryLink href={`/attendance/${row.employee.id}?month=${params.month}`}>{row.employee.name}</PrimaryLink>
          ),
        },
        { label: "状態", value: (row) => <AttendanceMonthBadge status={row.status} /> },
        { label: "部署", value: (row) => row.employee.department.name },
        params.month === today.slice(0, 7) && {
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
        {
          label: "勤務時間",
          sortKey: "worked",
          align: "right",
          value: (row) => formatMinutes(row.totals.workedMinutes),
        },
        { label: "残業", sortKey: "overtime", align: "right", value: (row) => formatMinutes(row.totals.overtimeMinutes) },
        { label: "休日勤務", align: "right", value: (row) => formatMinutes(row.totals.holidayMinutes) },
        { label: "深夜", align: "right", value: (row) => formatMinutes(row.totals.lateNightMinutes) },
        {
          label: "記録もれ",
          align: "right",
          value: (row) =>
            missingCount(row) > 0 ? <span className="font-bold text-warning">{missingCount(row)}日</span> : "–",
        },
      ]}
    >
      <AttendanceNav current="/attendance" />
    </DataList>
  );
}
