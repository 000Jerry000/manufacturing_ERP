import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { monthTick } from "@/features/reports/display";
import {
  attendanceByDepartment,
  attendanceByEmployee,
  attendanceByMonth,
  totalAttendance,
} from "@/features/reports/operations";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { getSystemSetting } from "@/features/settings/service";
import { hoursOf, hoursText } from "@/features/work-logs/summary";
import { formatCount } from "@/lib/format";
import { toDecimal } from "@/lib/money";

export const metadata: Metadata = { title: "勤怠の分析" };

export default async function AttendanceAnalysisPage({ searchParams }: PageProps<"/analysis/attendance">) {
  const context = await loadAnalysisContext("attendance", await searchParams);
  const { range } = context;
  // 月ごとの集計を先に読み込み、ほかの集計ではその結果を使う
  const [months, { overtimeLimitHours: limitHours }] = await Promise.all([attendanceByMonth(range), getSystemSetting()]);
  const [departments, employees] = await Promise.all([attendanceByDepartment(range), attendanceByEmployee(range)]);
  const total = totalAttendance(months);
  const personMonths = months.reduce((count, row) => count + row.employees, 0);

  return (
    <AnalysisPage
      analysis="attendance"
      context={context}
      description="勤怠の記録から、勤務時間、残業、遅刻と早退、休暇を集計します。承認した月は、承認したときの集計です。"
    >
      <StatTiles
        stats={[
          {
            label: "1人あたりの残業(月平均)",
            value: personMonths > 0 ? hoursText(toDecimal(total.overtimeMinutes).div(personMonths)) : "–",
            note: `残業の合計 ${hoursText(total.overtimeMinutes)}`,
          },
          {
            label: `残業が月${limitHours}時間を超えた人`,
            value: `${formatCount(total.overLimit)}名`,
            note: `延べ人数。最も長い月は ${hoursText(total.maxOvertimeMinutes)}`,
            alert: total.overLimit > 0,
          },
          {
            label: "遅刻と早退",
            value: `${formatCount(total.lateCount + total.earlyCount)}回`,
            note: `遅刻 ${formatCount(total.lateCount)}回、早退 ${formatCount(total.earlyCount)}回`,
          },
          {
            label: "休暇",
            value: `${formatCount(total.leaveDays)}日`,
            note: `欠勤 ${formatCount(total.absenceDays)}日、休日勤務 ${hoursText(total.holidayMinutes)}`,
            href: "/leaves/balances",
          },
        ]}
      />
      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <SectionCard title="月別の残業と休日勤務">
          <ColumnChart
            title="月別の残業と休日勤務"
            unit="時間"
            stacked
            series={[
              { key: "overtime", label: "残業" },
              { key: "holiday", label: "休日勤務" },
            ]}
            data={months.map((row) => ({
              label: monthTick(row.month),
              overtime: Number(hoursOf(row.overtimeMinutes)),
              holiday: Number(hoursOf(row.holidayMinutes)),
            }))}
          />
        </SectionCard>
        <SectionCard title="残業の多い社員" description="期間の合計が多い順に8名">
          <RankedBars
            empty="この期間の残業はありません。"
            bars={employees
              .filter((row) => row.overtimeMinutes > 0)
              .slice(0, 8)
              .map((row) => ({
                key: row.id,
                label: `${row.name}(${row.department})`,
                value: row.overtimeMinutes,
                display: hoursText(row.overtimeMinutes),
                href: `/attendance/${row.id}`,
                alert: row.overLimit > 0,
              }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4">
        <ReportTable table="attendance-by-month" rows={months} context={context} />
        <ReportTable table="attendance-by-department" rows={departments} context={context} />
        <ReportTable table="attendance-by-employee" rows={employees} context={context} />
      </div>
    </AnalysisPage>
  );
}
