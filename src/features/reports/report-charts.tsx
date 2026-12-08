import {
  type ChartPoint,
  type ChartSeries,
  type ChartUnit,
  ColumnChart,
  LevelChart,
  RankingChart,
  TrendChart,
} from "@/components/common/charts";
import { SectionCard } from "@/components/common/section-card";

/** 帳票と分析のグラフ。どの値も、同じ画面の表で正確な数字を確認できるようにすること */
export type ReportChart = {
  title: string;
  description?: string;
  unit: ChartUnit;
  series: readonly ChartSeries[];
  data: ChartPoint[];
} & (
  | { type: "columns"; stacked?: boolean }
  /** 大きい順に比べる横棒 */
  | { type: "ranking" }
  /** 残高のように、途切れず続く値 */
  | { type: "trend" }
  /** 率のように、高さを読み取る値 */
  | { type: "level"; limits?: { value: number; label: string }[] }
);

function Chart({ chart }: { chart: ReportChart }) {
  const { title, unit, series, data } = chart;
  const props = { title, unit, series, data };
  switch (chart.type) {
    case "columns":
      return <ColumnChart {...props} stacked={chart.stacked} />;
    case "ranking":
      return <RankingChart {...props} />;
    case "trend":
      return <TrendChart {...props} />;
    case "level":
      return <LevelChart {...props} limits={chart.limits} fromZero />;
  }
}

export const ChartCard = ({ chart }: { chart: ReportChart }) => (
  <SectionCard title={chart.title} description={chart.description}>
    <Chart chart={chart} />
  </SectionCard>
);

/** 2 つずつ並べる。1 つだけのときは、幅いっぱいに表示する */
export function ReportCharts({ charts }: { charts: ReportChart[] }) {
  if (charts.length === 0) return null;
  return (
    <div className={`mb-4 grid items-start gap-4 ${charts.length > 1 ? "xl:grid-cols-2" : ""}`}>
      {charts.map((chart) => (
        <ChartCard key={chart.title} chart={chart} />
      ))}
    </div>
  );
}
