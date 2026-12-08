import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { ProgressBar } from "@/components/common/progress-bar";
import { StatTiles } from "@/components/common/stat-tiles";
import { StatusBadge } from "@/components/common/status-badge";
import { loadCalendar } from "@/features/calendar/service";
import { CAPACITY_DAYS, getCapacityOutlook } from "@/features/production/capacity";
import { listDelays } from "@/features/production/delay-queries";
import { DelayTable } from "@/features/production/delay-table";
import { PlanNav } from "@/features/production/plan-nav";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "工程の能力と、生産の遅れ" };

const hours = (minutes: number) => `${(minutes / 60).toFixed(1)}時間`;
const monthDay = (isoDate: string) => isoDate.slice(5).replace("-", "/");

export default async function CapacityPage() {
  const { permissions } = await requirePermission("productionPlans.view");
  const today = businessToday();
  const calendar = await loadCalendar(db);
  const [capacity, delays] = await Promise.all([getCapacityOutlook(today, calendar), listDelays(today, calendar)]);
  const bottleneck = capacity.rows.find((row) => row.isBottleneck);
  const crowded = capacity.rows.filter((row) => row.overDates.length > 0);
  const late = delays.filter((row) => row.delay.level === "LATE");

  return (
    <>
      <PageHeader
        title="工程の能力と、生産の遅れ"
        description="工程の能力に対する仕事の量と、必要日に間に合わない生産を確認します。"
      trail={[{ label: "生産計画", href: "/production-plans" }]}
        />
      <PlanNav current="/production-plans/capacity" />
      <StatTiles
        stats={[
          {
            label: "ボトルネックの工程",
            value: bottleneck?.name ?? "なし",
            note: bottleneck ? `負荷率 ${bottleneck.percent}%` : "どの工程も、負荷率が80%未満です",
            alert: !!bottleneck && bottleneck.percent > 100,
          },
          {
            label: "能力を超える日がある工程",
            value: `${crowded.length}工程`,
            note: crowded.map((row) => row.name).join("、") || "1日の能力に収まっています",
          },
          { label: "必要日を過ぎた生産", value: `${late.length}件`, alert: late.length > 0 },
          { label: "遅れる見込みの生産", value: `${delays.length - late.length}件` },
        ]}
      />
      {bottleneck && (
        <Notice tone="warning">
          {`「${bottleneck.name}」が、これから${CAPACITY_DAYS}稼働日で最も混んでいます(負荷率 ${bottleneck.percent}%)。この工程の前に仕事がたまりやすいため、優先する製造指示を決めるか、日程を見直してください。`}
        </Notice>
      )}
      <TableCard
        title={`工程の能力(${monthDay(capacity.from)}〜${monthDay(capacity.to)}の${CAPACITY_DAYS}稼働日)`}
        aside={
          <div className="flex gap-2">
            <ExportButtons size="sm" path="/production-plans/capacity/export" params={{ table: "capacity" }} />
          </div>
        }
        rows={capacity.rows}
        rowKey={(row) => row.id}
        empty="社内の工程が登録されていません。"
        columns={[
          {
            label: "工程",
            value: (row) => (
              <span className="inline-flex items-center gap-2">
                {row.name}
                {row.isBottleneck && <StatusBadge tone="warning">ボトルネック</StatusBadge>}
              </span>
            ),
          },
          { label: "1日の能力", align: "right", value: (row) => hours(row.dailyCapacityMinutes) },
          { label: "期間の能力", align: "right", value: (row) => hours(row.capacityMinutes) },
          { label: "予定を過ぎた仕事", align: "right", value: (row) => hours(row.overdueMinutes) },
          { label: "予定の仕事", align: "right", value: (row) => hours(row.plannedMinutes) },
          {
            label: "負荷率",
            value: (row) => (
              <ProgressBar
                value={row.percent}
                max={100}
                label={`${row.name}の負荷率`}
                text={`${row.percent}%`}
                alert={row.percent > 100}
              />
            ),
          },
          {
            label: "最も忙しい日",
            value: (row) => (row.peak ? `${monthDay(row.peak.date)}(${row.peak.percent}%)` : "–"),
          },
          {
            label: "能力を超える日",
            className: "max-w-72 whitespace-normal",
            value: (row) => row.overDates.map(monthDay).join("、") || "–",
          },
        ]}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        予定の時間から、作業した時間を引いた残りで計算します。予定の日を過ぎても終わっていない仕事は、この期間に行うものとして加えます。
      </p>
      <DelayTable
        className="mt-4"
        title={`遅れている生産と、遅れる見込みの生産(${delays.length}件)`}
        rows={delays}
        canViewSalesOrders={permissions.has("salesOrders.view")}
        aside={
          <div className="flex gap-2">
            <ExportButtons size="sm" path="/production-plans/capacity/export" params={{ table: "delays" }} />
          </div>
        }
      />
      <p className="mt-2 text-xs text-muted-foreground">
        完了の見込みは、残っている工程を、今日から順に割り付け直した日です。最終検査と承認にかかる日数は含みません。
      </p>
    </>
  );
}
