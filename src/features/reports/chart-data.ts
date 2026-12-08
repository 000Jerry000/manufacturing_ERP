import type { ChartPoint } from "@/components/common/charts";
import { COST_ELEMENT_LABELS } from "@/features/costs/schema";
import { monthTick } from "@/features/reports/display";
import type { CostMonth } from "@/features/reports/operations";
import type { SalesShare } from "@/features/reports/queries";
import type { ReportChart } from "@/features/reports/report-charts";
import { type EfficiencyMonth, type MaterialMonth, type MaterialUsage, type TurnoverMonth, turnoverOf } from "@/features/reports/supply-queries";
import type { YearOverYearRow } from "@/features/reports/trade-queries";
import { type WorkGroupRow, efficiencyOf } from "@/features/work-logs/summary";
import { type Decimal, percentOf } from "@/lib/money";

/** 帳票と分析の両方で使うグラフ */

/** 求められない率は、線を途切れさせる */
export const pointOf = (value: string) => (value === "" ? null : Number(value));

/** 集計した金額は円未満を四捨五入する */
export const amountOf = (value: Decimal) => value.round().toNumber();

/** 横棒で比べる件数。残りは表で確認できる */
export const TOP = 10;

export function rankingChart<Row extends { name: string }>(
  rows: Row[],
  value: (row: Row) => number,
  chart: Pick<ReportChart, "title" | "description" | "unit"> & { label: string },
): ReportChart {
  const { label, ...options } = chart;
  return {
    type: "ranking",
    ...options,
    series: [{ key: "value", label }],
    data: rows.slice(0, TOP).map((row): ChartPoint => ({ label: row.name, value: value(row) })),
  };
}

export const yearOverYearChart = (rows: YearOverYearRow[]): ReportChart => ({
  type: "columns",
  title: "売上高の前年同月との比較",
  description: "このシステムを使い始める前の売上を含みます",
  unit: "円",
  series: [
    { key: "amount", label: "売上高" },
    { key: "previous", label: "前年同月" },
  ],
  data: rows.map((row) => ({
    label: monthTick(row.month),
    amount: amountOf(row.amount),
    previous: row.previousAmount.gt(0) ? amountOf(row.previousAmount) : null,
  })),
});

export const salesRanking = (rows: SalesShare[], target: "得意先" | "製品"): ReportChart =>
  rankingChart(rows.filter((row) => row.id && row.amount.gt(0)), (row) => amountOf(row.amount), {
    title: `${target}別の売上高`,
    description: `売上高の大きい順に${TOP}件まで`,
    unit: "円",
    label: "売上高",
  });

export const grossMarginChart = (rows: { month: string; amount: Decimal; cost: Decimal }[]): ReportChart => ({
  type: "level",
  title: "粗利率の推移",
  description: "計上した売上の、粗利 ÷ 売上高",
  unit: "%",
  series: [{ key: "rate", label: "粗利率" }],
  data: rows.map((row) => ({
    label: monthTick(row.month),
    rate: row.amount.gt(0) ? percentOf(row.amount.sub(row.cost), row.amount)!.toDecimalPlaces(1).toNumber() : null,
  })),
});

export const efficiencyChart = (rows: EfficiencyMonth[]): ReportChart => ({
  type: "level",
  title: "能率の推移",
  description: "標準時間 ÷ 作業時間。100%を超えると、標準より速く作業しています",
  unit: "%",
  limits: [{ value: 100, label: "標準どおり" }],
  series: [{ key: "efficiency", label: "能率" }],
  data: rows.map((row) => ({ label: monthTick(row.month), efficiency: pointOf(efficiencyOf(row)) })),
});

export const turnoverChart = (rows: TurnoverMonth[]): ReportChart => ({
  type: "level",
  title: "在庫回転率の推移",
  description: "1か月の払出額 ÷ 月初と月末の平均の在庫金額。今月は途中までの集計です",
  unit: "回",
  series: [
    { key: "material", label: "材料" },
    { key: "product", label: "製品" },
  ],
  data: rows.map((row) => ({
    label: monthTick(row.month),
    material: pointOf(turnoverOf(row.material)),
    product: pointOf(turnoverOf(row.product)),
  })),
});

export const materialUsageChart = (rows: MaterialMonth[]): ReportChart => ({
  type: "columns",
  title: "材料の使用額と仕入高",
  description: "使用額は、製造へ出庫した金額から戻した金額を引いた額",
  unit: "円",
  series: [
    { key: "used", label: "使用額" },
    { key: "received", label: "仕入高" },
  ],
  data: rows.map((row) => ({ label: monthTick(row.month), used: amountOf(row.used), received: amountOf(row.received) })),
});

export const materialRanking = (rows: MaterialUsage[]): ReportChart =>
  rankingChart(rows, (row) => amountOf(row.amount), {
    title: "使用額の多い材料",
    description: `使用額の大きい順に${TOP}件まで`,
    unit: "円",
    label: "使用額",
  });

export const costCompositionChart = (rows: CostMonth[]): ReportChart => ({
  type: "columns",
  stacked: true,
  title: "製造原価の構成",
  description: "完成した月ごとの、実際原価の内訳",
  unit: "円",
  series: Object.entries(COST_ELEMENT_LABELS).map(([key, label]) => ({ key, label })),
  data: rows.map((row) => ({
    label: monthTick(row.month),
    material: amountOf(row.elements.material),
    labor: amountOf(row.elements.labor),
    overhead: amountOf(row.elements.overhead),
    outsourcing: amountOf(row.elements.outsourcing),
  })),
});

/** 同じ社員が異動していれば、部署ごとに分けて並べる */
export function employeeEfficiencyChart(rows: WorkGroupRow[]): ReportChart {
  const measured = rows
    .filter((row) => efficiencyOf(row) !== "")
    .toSorted((a, b) => Number(efficiencyOf(b)) - Number(efficiencyOf(a)));
  return {
    type: "ranking",
    title: "社員別の能率",
    description: "標準時間 ÷ 作業時間。担当する工程や製品の違いも影響します",
    unit: "%",
    series: [{ key: "value", label: "能率" }],
    data: measured.map((row) => ({ label: `${row.name}(${row.note})`, value: Number(efficiencyOf(row)) })),
  };
}
