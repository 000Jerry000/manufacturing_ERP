"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { formatCount } from "@/lib/format";

/**
 * グラフの共通部品。
 * 値は描画と目安の表示だけに使うため数値で受け取る。正確な金額は、同じ画面の表で確認できるようにすること。
 */

export type ChartUnit = "円" | "件" | "個" | "時間";
export type ChartPoint = { label: string } & Record<string, number | string>;
export type ChartSeries = { key: string; label: string };

type ChartProps = {
  /** グラフの内容を表す名前(画面読み上げ用) */
  title: string;
  data: ChartPoint[];
  series: readonly ChartSeries[];
  unit: ChartUnit;
};

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];
const HEIGHT = 260;
const compact = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 });
const axisText = { fontSize: 11, fill: "var(--muted-foreground)" };

const tickText = (value: number) => (Math.abs(value) < 10_000 ? formatCount(value) : compact.format(value));

const axesOf = (unit: ChartUnit) => (
  <>
    <CartesianGrid vertical={false} stroke="var(--border)" />
    <ReferenceLine y={0} stroke="var(--input)" />
    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisText} tickMargin={6} interval="equidistantPreserveEnd" />
    <YAxis
      tickLine={false}
      axisLine={false}
      tick={axisText}
      width={52}
      allowDecimals={unit === "時間"}
      tickFormatter={tickText}
    />
  </>
);

function ChartTooltip({ active, payload, label, series, unit }: Partial<TooltipContentProps<number, string>> & {
  series: readonly ChartSeries[];
  unit: ChartUnit;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 text-muted-foreground">{label}</p>
      {series.map(({ key, label: name }, index) => (
        <p key={key} className="flex items-center gap-2">
          <span className="h-0.5 w-3 shrink-0" style={{ background: COLORS[index] }} aria-hidden />
          <strong className="tabular-nums">
            {formatCount(Number(payload.find((item) => item.dataKey === key)?.value ?? 0))}
            {unit}
          </strong>
          <span className="text-muted-foreground">{name}</span>
        </p>
      ))}
    </div>
  );
}

/** 系列が 1 つなら見出しで分かるため、凡例は出さない */
function Legend({ series }: { series: readonly ChartSeries[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
      {series.map(({ key, label }, index) => (
        <li key={key} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs" style={{ background: COLORS[index] }} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}

/** 月ごとの金額や件数を比べる縦棒。stacked では、内訳として積み上げる */
export function ColumnChart({ title, data, series, unit, stacked = false }: ChartProps & { stacked?: boolean }) {
  return (
    <figure aria-label={title}>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={HEIGHT}>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="24%">
          {axesOf(unit)}
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            isAnimationActive={false}
            content={<ChartTooltip series={series} unit={unit} />}
          />
          {series.map(({ key, label }, index) => (
            <Bar
              key={key}
              dataKey={key}
              name={label}
              stackId={stacked ? "stack" : undefined}
              fill={COLORS[index]}
              maxBarSize={24}
              radius={!stacked || index === series.length - 1 ? [4, 4, 0, 0] : 0}
              // 積み上げた部分の境目に、背景色のすき間を空ける
              stroke={stacked ? "var(--card)" : undefined}
              strokeWidth={stacked ? 1 : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** 残高のように、途切れず続く値の推移 */
export function TrendChart({ title, data, series, unit }: ChartProps) {
  return (
    <figure aria-label={title}>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={HEIGHT}>
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          {axesOf(unit)}
          <Tooltip
            cursor={{ stroke: "var(--input)" }}
            isAnimationActive={false}
            content={<ChartTooltip series={series} unit={unit} />}
          />
          {series.map(({ key, label }, index) => (
            <Area
              key={key}
              dataKey={key}
              name={label}
              stroke={COLORS[index]}
              strokeWidth={2}
              fill={COLORS[index]}
              fillOpacity={0.1}
              activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  );
}
