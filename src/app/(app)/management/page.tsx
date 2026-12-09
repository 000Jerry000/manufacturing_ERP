import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ColumnChart, LevelChart } from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";
import { type Stat, StatTiles } from "@/components/common/stat-tiles";
import { orderSummary, receivableSummary } from "@/features/dashboard/queries";
import { countOpenDefects } from "@/features/defect-reports/queries";
import { monthTick, percentText, yen } from "@/features/reports/display";
import { type ManagementMonth, managementByMonth } from "@/features/reports/operations";
import { defectRateOf, percentOf } from "@/features/reports/queries";
import { AnalysisPage, ReportTable, loadAnalysisContext } from "@/features/reports/report-page";
import { getSystemSetting } from "@/features/settings/service";
import { efficiencyOf, hoursText } from "@/features/work-logs/summary";
import { businessToday, formatCount } from "@/lib/format";
import { hrefIf } from "@/lib/permissions";
import { toDecimal } from "@/lib/money";
import { monthLabel } from "@/lib/work-calendar";

export const metadata: Metadata = { title: "経営ダッシュボード" };

const numberOrNull = (value: string) => (value ? Number(value) : null);

const marginOf = ({ sales }: ManagementMonth) => percentOf(sales.amount.sub(sales.cost), sales.amount);
const onTimeOf = ({ production }: ManagementMonth) => percentOf(production.onTime, production.completed);
const defectOf = ({ production }: ManagementMonth) => defectRateOf(production.defects, production.processed);
const varianceOf = ({ costs }: ManagementMonth) => percentOf(costs.actual.sub(costs.planned), costs.planned);

/** 前の月からの差(ポイント) */
function pointsFrom(current: string, previous: string | undefined): string {
  if (!current || !previous) return "";
  const difference = toDecimal(current).sub(toDecimal(previous));
  return `前の月 ${previous}%(${difference.gt(0) ? "+" : ""}${difference}ポイント)`;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="mb-6">
    <h2 className="mb-3 font-bold">{title}</h2>
    {children}
  </section>
);

export default async function ManagementPage({ searchParams }: PageProps<"/management">) {
  const context = await loadAnalysisContext("management", await searchParams);
  const { permissions, range } = context;
  const [{ overtimeLimitHours }, months, orders, receivables, defects] = await Promise.all([
    getSystemSetting(),
    managementByMonth(range),
    orderSummary(),
    receivableSummary(),
    countOpenDefects(),
  ]);
  const showCost = permissions.has("costs.view");
  const last = months.at(-1)!;
  const previous = months.at(-2);
  // 今月の金額は途中までのため、1 か月分の前の月とは、増減の割合を比べない
  const today = businessToday();
  const isCurrent = last.month === today.slice(0, 7);
  const salesChange =
    previous && !isCurrent ? percentOf(last.sales.amount.sub(previous.sales.amount), previous.sales.amount) : "";

  const stats: (Stat | false)[] = [
    {
      label: "売上高",
      value: yen(last.sales.amount),
      note:
        previous &&
        `前の月 ${yen(previous.sales.amount)}${salesChange ? `(${salesChange.startsWith("-") ? "" : "+"}${salesChange}%)` : ""}`,
      href: "/analysis/sales",
    },
    showCost && {
      label: "粗利率",
      value: percentText(marginOf(last)),
      note: pointsFrom(marginOf(last), previous && marginOf(previous)) || `粗利 ${yen(last.sales.amount.sub(last.sales.cost))}`,
      href: "/analysis/sales",
    },
    {
      label: "受注残高(現在)",
      value: yen(orders.backlog),
      note: `受注中 ${formatCount(orders.open)}件、うち納期遅れ ${formatCount(orders.late)}件`,
      href: "/analysis/orders",
    },
    {
      label: "期日を過ぎた売掛金(現在)",
      value: yen(receivables.overdue.amount),
      note: `未回収 ${yen(receivables.open.amount)}のうち ${formatCount(receivables.overdue.count)}件`,
      href: "/analysis/receivables",
      alert: receivables.overdue.count > 0,
    },
    {
      label: "納期遵守率",
      value: percentText(onTimeOf(last)),
      note: pointsFrom(onTimeOf(last), previous && onTimeOf(previous)) || `完成 ${formatCount(last.production.completed)}件`,
      href: "/analysis/production",
    },
    {
      label: "不良率",
      value: percentText(defectOf(last)),
      note: pointsFrom(defectOf(last), previous && defectOf(previous)) || "不良数 ÷ 延べ加工数",
      href: hrefIf(permissions, "inspections.view", "/analysis/quality"),
    },
    showCost && {
      label: "原価の差異率",
      value: percentText(varianceOf(last)),
      note: `完成した製造の実際原価 ${yen(last.costs.actual)}、見込み ${yen(last.costs.planned)}`,
      href: "/analysis/costs",
      alert: last.costs.actual.gt(last.costs.planned),
    },
    {
      label: "1人あたりの残業",
      value: last.averageOvertime ? `${last.averageOvertime}時間` : "–",
      note: `月${overtimeLimitHours}時間を超えた人 ${formatCount(last.attendance.overLimit)}名`,
      href: hrefIf(permissions, "attendance.view", "/analysis/attendance"),
      alert: last.attendance.overLimit > 0,
    },
    {
      label: "能率",
      value: percentText(efficiencyOf(last.labor)),
      note: `作業時間 ${hoursText(last.labor.minutes)}、標準 ${hoursText(last.labor.standard)}`,
      href: hrefIf(permissions, "costs.view", "/analysis/labor"),
    },
    {
      label: "未完了の不適合(現在)",
      value: `${formatCount(defects.reports)}件`,
      note: `期限を過ぎた対策 ${formatCount(defects.overdue)}件`,
      href: hrefIf(permissions, "inspections.view", "/defect-reports?status=ACTIVE"),
      alert: defects.overdue > 0,
    },
  ];

  return (
    <AnalysisPage
      analysis="management"
      context={context}
      title="経営ダッシュボード"
      description="販売、生産、品質、原価、労務の主な指標です。数字を選ぶと、元になった分析を開けます。"
    >
      <Section title={`${monthLabel(last.month)}の状況${isCurrent ? `(${Number(today.slice(8))}日まで)` : ""}`}>
        <StatTiles className="mb-0" stats={stats} />
      </Section>
      <Section title="月ごとの推移">
        <div className="grid gap-4 xl:grid-cols-2">
          <SectionCard title={showCost ? "売上高と粗利" : "売上高"} description="このシステムで計上した分。使い始める前の売上は含みません">
            <ColumnChart
              title="売上高と粗利"
              unit="円"
              series={[{ key: "sales", label: "売上高" }, ...(showCost ? [{ key: "profit", label: "粗利" }] : [])]}
              data={months.map(({ month, sales }) => ({
                label: monthTick(month),
                sales: sales.amount.toNumber(),
                ...(showCost && { profit: sales.amount.sub(sales.cost).toDecimalPlaces(0).toNumber() }),
              }))}
            />
          </SectionCard>
          <SectionCard title="受注高">
            <ColumnChart
              title="受注高"
              unit="円"
              series={[{ key: "amount", label: "受注高" }]}
              data={months.map(({ month, orders: row }) => ({ label: monthTick(month), amount: row.amount.toNumber() }))}
            />
          </SectionCard>
          <SectionCard title="納期遵守率と能率" description="納期遵守率は必要日までに完成した割合、能率は標準時間 ÷ 作業時間">
            <LevelChart
              title="納期遵守率と能率"
              unit="%"
              fromZero
              series={[
                { key: "onTime", label: "納期遵守率" },
                { key: "efficiency", label: "能率" },
              ]}
              data={months.map((row) => ({
                label: monthTick(row.month),
                onTime: numberOrNull(onTimeOf(row)),
                efficiency: numberOrNull(efficiencyOf(row.labor)),
              }))}
            />
          </SectionCard>
          <SectionCard title="不良率" description="作業中と検査で見つけた不良 ÷ 延べ加工数">
            <LevelChart
              title="不良率"
              unit="%"
              fromZero
              series={[{ key: "rate", label: "不良率" }]}
              data={months.map((row) => ({ label: monthTick(row.month), rate: numberOrNull(defectOf(row)) }))}
            />
          </SectionCard>
          {showCost && (
            <SectionCard title="製造原価の見込みと実際" description="完成した月ごとの合計">
              <ColumnChart
                title="製造原価の見込みと実際"
                unit="円"
                series={[
                  { key: "planned", label: "見込み" },
                  { key: "actual", label: "実際" },
                ]}
                data={months.map(({ month, costs }) => ({
                  label: monthTick(month),
                  planned: costs.planned.toNumber(),
                  actual: costs.actual.toNumber(),
                }))}
              />
            </SectionCard>
          )}
          <SectionCard title="1人あたりの残業時間" description="残業の合計 ÷ 出勤した社員の数">
            <ColumnChart
              title="1人あたりの残業時間"
              unit="時間"
              series={[{ key: "overtime", label: "残業" }]}
              data={months.map((row) => ({
                label: monthTick(row.month),
                overtime: row.averageOvertime?.toNumber() ?? 0,
              }))}
            />
          </SectionCard>
        </div>
      </Section>
      <ReportTable table="management-by-month" rows={months} context={context} />
    </AnalysisPage>
  );
}
