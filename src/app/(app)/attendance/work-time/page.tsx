import type { Metadata } from "next";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { MonthNav } from "@/components/common/month-nav";
import { PageHeader } from "@/components/common/page-header";
import { StatTiles } from "@/components/common/stat-tiles";
import { StatusBadge } from "@/components/common/status-badge";
import { AttendanceNav } from "@/features/attendance/attendance-nav";
import { clockTime } from "@/features/attendance/columns";
import { ATTENDANCE_TYPE_LABELS, monthParams } from "@/features/attendance/schema";
import { WORK_TIME_ISSUES } from "@/features/attendance/calc";
import { getWorkTimeReconciliation } from "@/features/attendance/work-time-queries";
import { formatCount, formatMinutes } from "@/lib/format";
import { monthLabel, weekdayLabel } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工数と勤怠の照合" };

const PATH = "/attendance/work-time";
const minutesCell = (minutes: number | null) => (minutes === null ? "–" : formatMinutes(minutes));

export default async function WorkTimePage({ searchParams }: PageProps<"/attendance/work-time">) {
  await requirePermission("attendance.view");
  const { month } = monthParams.parse(await searchParams);
  const { rows, issues } = await getWorkTimeReconciliation(month);
  const attended = rows.reduce((total, row) => total + row.attendedMinutes, 0);
  const worked = rows.reduce((total, row) => total + row.workMinutes, 0);

  return (
    <>
      <PageHeader
        title="工数と勤怠の照合"
        description="作業の実績(工数)と出退勤の記録を、社員と日ごとに突き合わせます。勤務時間から工数を引いた残りは、間接時間です。"
        trail={[{ label: "勤怠", href: "/attendance" }]}
        actions={<MonthNav path={PATH} month={month} />}
      />
      <AttendanceNav current={PATH} />
      <StatTiles
        className="mt-4"
        stats={[
          { label: `${monthLabel(month)}の工数`, value: formatMinutes(worked), note: `作業した社員 ${formatCount(rows.length)}名` },
          { label: "勤務時間(作業した社員)", value: formatMinutes(attended), note: "出勤と退勤がそろった日だけ" },
          {
            label: "直接作業率",
            value: attended > 0 ? `${(Math.round((worked / attended) * 1000) / 10).toFixed(1)}%` : "–",
            note: "工数 ÷ 勤務時間",
          },
          { label: "確認が必要な日", value: `${formatCount(issues.length)}件`, alert: issues.length > 0 },
        ]}
      />
      <TableCard
        title="社員ごとの集計"
        rows={rows}
        rowKey={(row) => row.employee.id}
        empty={`${monthLabel(month)}に作業の実績はありません。`}
        columns={[
          { label: "社員番号", value: (row) => row.employee.code },
          {
            label: "氏名",
            value: (row) => (
              <PrimaryLink href={`/attendance/${row.employee.id}?month=${month}`}>{row.employee.name}</PrimaryLink>
            ),
          },
          { label: "部署", value: (row) => row.employee.department.name },
          { label: "作業した日", align: "right", value: (row) => `${formatCount(row.workDays)}日` },
          { label: "勤務時間", align: "right", value: (row) => minutesCell(row.attendedMinutes) },
          { label: "工数", align: "right", value: (row) => minutesCell(row.workMinutes) },
          {
            label: "直接作業率",
            align: "right",
            value: (row) => (row.directRate === null ? "–" : `${row.directRate.toFixed(1)}%`),
          },
          {
            label: "確認が必要な日",
            align: "right",
            value: (row) =>
              row.issueDays > 0 ? <span className="font-bold text-warning">{formatCount(row.issueDays)}日</span> : "–",
          },
        ]}
      />
      <TableCard
        className="mt-4"
        title={`確認が必要な日(${formatCount(issues.length)}件)`}
        rows={issues}
        rowKey={(row) => `${row.employeeId} ${row.date}`}
        empty="工数と勤怠の食い違いはありません。"
        columns={[
          { label: "日付", value: (row) => `${row.date.replaceAll("-", "/")}(${weekdayLabel(row.date)})` },
          {
            label: "社員",
            value: (row) => (
              <PrimaryLink href={`/work-logs?q=${encodeURIComponent(row.employee.code)}&from=${row.date}&to=${row.date}`}>
                {row.employee.code} {row.employee.name}
              </PrimaryLink>
            ),
          },
          { label: "勤怠", value: (row) => (row.type ? ATTENDANCE_TYPE_LABELS[row.type] : "–") },
          { label: "出勤", align: "right", value: (row) => clockTime(row.date, row.clockInAt) || "–" },
          { label: "退勤", align: "right", value: (row) => clockTime(row.date, row.clockOutAt) || "–" },
          { label: "勤務時間", align: "right", value: (row) => minutesCell(row.attendedMinutes) },
          { label: "工数", align: "right", value: (row) => `${minutesCell(row.workMinutes)}(${row.logCount}件)` },
          {
            label: "内容",
            value: (row) => (
              <span className="flex flex-wrap gap-1">
                {row.issues.map((issue) => (
                  <StatusBadge key={issue} tone="warning">
                    {WORK_TIME_ISSUES[issue]}
                  </StatusBadge>
                ))}
              </span>
            ),
          },
        ]}
      />
    </>
  );
}
