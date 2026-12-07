import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart, TrendChart } from "@/components/common/charts";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { ProgressBar } from "@/components/common/progress-bar";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { loadCalendar } from "@/features/calendar/service";
import { delaysOf } from "@/features/production/delay-queries";
import { DelayTable } from "@/features/production/delay-table";
import { listOpenProductionOrders } from "@/features/production/queries";
import { DepartmentFilter } from "@/features/production-progress/department-filter";
import { ProgressNav } from "@/features/production-progress/progress-nav";
import { outputByDay, processResults } from "@/features/production-progress/queries";
import { PERIODS, overviewSchema } from "@/features/production-progress/schema";
import { accumulate, achievement, periodStart } from "@/features/production-progress/summary";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatCount } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "生産進捗" };

/** 概況に表示する、遅れている生産の件数 */
const DELAY_LIMIT = 10;

const SERIES = [
  { key: "planned", label: "計画" },
  { key: "actual", label: "実績" },
];

const monthDay = (isoDate: string) => `${Number(isoDate.slice(5, 7))}/${Number(isoDate.slice(8))}`;

export default async function ProductionProgressPage({ searchParams }: PageProps<"/production-progress">) {
  const { permissions } = await requirePermission("productionOrders.view");
  const params = overviewSchema.parse(await searchParams);
  const { department } = params;
  const today = businessToday();
  const calendar = await loadCalendar(db);
  const from = periodStart(today, Number(params.period), calendar);
  const [orders, days, processes] = await Promise.all([
    listOpenProductionOrders(department),
    outputByDay(from, today, calendar, department),
    processResults(from, today, department),
  ]);
  const delays = delaysOf(orders, today, calendar);
  const late = delays.filter((row) => row.delay.level === "LATE").length;
  const countOf = (status: string) => orders.filter((order) => order.status === status).length;
  const todays = days.find((row) => row.date === today) ?? { planned: 0, actual: 0 };
  const cumulative = accumulate(days);
  const totals = cumulative.at(-1) ?? { planned: 0, actual: 0 };
  const rate = achievement(totals.planned, totals.actual);
  const good = processes.reduce((total, row) => total + row.good, 0);
  const defect = processes.reduce((total, row) => total + row.defect, 0);
  const toChart = (rows: typeof days) =>
    rows.map((row) => ({ label: monthDay(row.date), planned: row.planned, actual: row.actual }));
  const scope = department === "ALL" ? "" : `&department=${department}`;

  return (
    <>
      <PageHeader
        title="生産進捗"
        description="製造の進み具合と遅れ、毎日の出来高を、計画と比べて確認します。"
        trail={[{ label: "生産管理" }]}
      />
      <ProgressNav current="/production-progress" department={department} />
      <DepartmentFilter path="/production-progress" params={params}>
        <FilterField id="period" label="集計する期間">
          <FilterSelect id="period" name="period" defaultValue={params.period} options={optionsOf(PERIODS)} />
        </FilterField>
      </DepartmentFilter>
      <StatTiles
        stats={[
          {
            label: "製造中の製造指示",
            value: `${countOf("RELEASED") + countOf("IN_PROGRESS")}件`,
            note: `うち着手前 ${countOf("RELEASED")}件`,
            href: `/production-progress/orders${department === "ALL" ? "" : `?department=${department}`}`,
          },
          {
            label: "完成を待つもの",
            value: `${countOf("INSPECTION")}件`,
            note: "最終検査と完成の登録を待っています",
            href: `/production-completions?view=WAITING${scope}`,
          },
          {
            label: "必要日を過ぎたもの",
            value: `${late}件`,
            note: `ほかに遅れる見込み ${delays.length - late}件`,
            href: `/production-orders?status=LATE${scope}`,
            alert: late > 0,
          },
          {
            label: "今日の出来高",
            value: formatCount(todays.actual),
            note: `今日の計画 ${formatCount(todays.planned)}`,
          },
          {
            label: "計画に対する出来高",
            value: rate === null ? "–" : `${rate}%`,
            note: `実績 ${formatCount(totals.actual)} / 計画 ${formatCount(totals.planned)}`,
          },
          {
            label: "予定日までに終わった工程",
            value: `${achievement(
              processes.reduce((total, row) => total + row.due, 0),
              processes.reduce((total, row) => total + row.onTime, 0),
            ) ?? "–"}%`,
            note: PERIODS[params.period],
          },
          {
            label: "工程の不良率",
            value: `${good + defect > 0 ? ((defect / (good + defect)) * 100).toFixed(1) : "0.0"}%`,
            note: `不良 ${formatCount(defect)}`,
          },
          {
            label: "いま作業中",
            value: `${processes.reduce((total, row) => total + row.running, 0)}人`,
            note: "作業の開始を記録した人",
            href: permissions.has("workLogs.view") ? "/work-logs?status=RUNNING" : undefined,
          },
        ]}
      />
      <DelayTable
        className="mb-5"
        title={`遅れている生産と、遅れる見込みの生産(${delays.length}件)`}
        rows={delays.slice(0, DELAY_LIMIT)}
        canViewSalesOrders={permissions.has("salesOrders.view")}
        aside={
          delays.length > DELAY_LIMIT && (
            <Link
              href={`/production-progress/orders?state=DELAYED${scope}`}
              className="text-sm text-primary hover:underline"
            >
              すべて見る
            </Link>
          )
        }
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <SectionCard title="毎日の出来高" description="最後の工程の良品数と、その日に完了する予定だった製造数">
          <ColumnChart title="毎日の出来高と計画" data={toChart(days)} series={SERIES} unit="個" />
        </SectionCard>
        <SectionCard title="計画と実績の累計" description={`${monthDay(from)}からの合計。実績が下にあるほど、計画から遅れています`}>
          <TrendChart title="計画と実績の累計" data={toChart(cumulative)} series={SERIES} unit="個" />
        </SectionCard>
      </div>
      <TableCard
        className="mt-5"
        title={`工程ごとの予定と実績(${PERIODS[params.period]})`}
        aside={
          <div className="flex gap-2">
            <ExportButtons path="/production-progress/export" params={params} />
          </div>
        }
        rows={processes}
        rowKey={(row) => row.id}
        empty="この期間に予定も実績もありません。"
        columns={[
          { label: "工程", value: (row) => `${row.name}${row.isOutsourced ? "(外注)" : ""}` },
          { label: "終わる予定", align: "right", value: (row) => `${row.due}件` },
          {
            label: "予定日までに終わった割合",
            value: (row) => (
              <ProgressBar
                value={row.onTime}
                max={row.due}
                label={`${row.name}が予定日までに終わった割合`}
                text={row.due > 0 ? `${row.onTime} / ${row.due}件` : "–"}
              />
            ),
          },
          { label: "終わった工程", align: "right", value: (row) => `${row.completed}件` },
          { label: "良品", align: "right", value: (row) => formatCount(row.good) },
          { label: "不良", align: "right", value: (row) => formatCount(row.defect) },
          { label: "不良率", align: "right", value: (row) => `${row.defectPercent.toFixed(1)}%` },
          {
            label: "時間(実績/予定)",
            align: "right",
            value: (row) =>
              row.isOutsourced ? "–" : `${(row.actualMinutes / 60).toFixed(1)} / ${(row.plannedMinutes / 60).toFixed(1)}時間`,
          },
        ]}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        良品、不良、時間は、この期間に終わった工程の合計です。数は、製品の単位(個・台)を区別せずに合計しています。
      </p>
    </>
  );
}
