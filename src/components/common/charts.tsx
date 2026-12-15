"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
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

/** 空にすると、数だけを表示する(単位の違うものを合計した数など) */
export type ChartUnit = "円" | "件" | "個" | "時間" | "%" | "回" | "日" | "";
/** 値が null の点は、線をつながずに空ける */
export type ChartPoint = { label: string } & Record<string, number | string | null>;
export type ChartSeries = {
  key: string;
  label: string;
  /** 不合格のように、悪い結果を表す系列だけに指定する */
  isCritical?: boolean;
};

type ChartProps = {
  /** グラフの内容を表す名前(画面読み上げ用) */
  title: string;
  data: ChartPoint[];
  series: readonly ChartSeries[];
  unit: ChartUnit;
};

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
const colorOf = (series: ChartSeries, index: number) => (series.isCritical ? "var(--destructive)" : COLORS[index]);
const HEIGHT = 260;
const compact = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 });
/** 測定値は小数第 4 位まで記録する */
const decimals = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 4 });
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
      allowDecimals={unit === "時間" || unit === "%"}
      tickFormatter={tickText}
    />
  </>
);

function ChartTooltip({ active, payload, label, series, unit }: Partial<TooltipContentProps<number, string>> & {
  series: readonly ChartSeries[];
  unit: string;
}) {
  if (!active || !payload?.length) return null;
  const textOf = (key: string) => {
    const value = payload[0]?.payload?.[key] as number | null | undefined;
    return typeof value === "number" ? `${decimals.format(value)}${unit}` : "–";
  };
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 text-muted-foreground">{[label, payload[0]?.payload?.note].filter(Boolean).join(" ")}</p>
      {series.map((row, index) => (
        <p key={row.key} className="flex items-center gap-2">
          <span className="h-0.5 w-3 shrink-0" style={{ background: colorOf(row, index) }} aria-hidden />
          <strong className="tabular-nums">{textOf(row.key)}</strong>
          <span className="text-muted-foreground">{row.label}</span>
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
      {series.map((row, index) => (
        <li key={row.key} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs" style={{ background: colorOf(row, index) }} aria-hidden />
          {row.label}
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
          {series.map((row, index) => (
            <Bar
              key={row.key}
              dataKey={row.key}
              name={row.label}
              stackId={stacked ? "stack" : undefined}
              fill={colorOf(row, index)}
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

/** 1 行の高さ。棒の太さと、行の間の余白を含む */
const RANK_HEIGHT = 30;
/** 名前の欄に入る長さ。全角を 2、半角を 1 と数える */
const NAME_WIDTH = 24;

function shorten(text: string): string {
  let width = 0;
  const end = Array.from(text).findIndex((char) => (width += /[ -~]/.test(char) ? 1 : 2) > NAME_WIDTH);
  return end < 0 ? text : `${Array.from(text).slice(0, end - 1).join("")}…`;
}

type NameTickProps = {
  y?: number | string;
  index?: number;
  payload?: { value: string };
  data?: readonly ChartPoint[];
  /** 棒の左ではなく、棒の上に 1 行で書く */
  isAbove?: boolean;
};

/** 名前は、棒の根元ではなく左端にそろえて読みやすくする。data の点に note があれば、2 行目に示す */
function NameTick({ y, index, payload, data, isAbove = false }: NameTickProps) {
  const name = payload?.value ?? "";
  const note = data?.[index!]?.note;
  return (
    <text x={isAbove ? 6 : 0} y={y} dy={isAbove ? "-1.1em" : note ? "-0.3em" : "0.35em"} fontSize={12} fill="var(--foreground)">
      <title>{note ? `${name} ${note}` : name}</title>
      {isAbove ? name : shorten(name)}
      {note && (
        <tspan x={isAbove ? undefined : 0} dx={isAbove ? 8 : 0} dy={isAbove ? 0 : "1.25em"} fill="var(--muted-foreground)" fontSize={11}>
          {shorten(String(note))}
        </tspan>
      )}
    </text>
  );
}

/** 得意先や製品を、値の大きい順に比べる横棒。値を棒の先に示すため、目盛りは付けない */
export function RankingChart({ title, data, series, unit }: ChartProps) {
  if (data.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">この期間のデータはありません。</p>;
  }
  const [main] = series;
  const valueText = (value: unknown) => `${decimals.format(Number(value))}${unit}`;
  return (
    <figure aria-label={title}>
      <ResponsiveContainer width="100%" height={data.length * RANK_HEIGHT + 8}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 92, bottom: 4, left: 0 }} barCategoryGap="30%">
          <XAxis type="number" hide domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]} />
          <YAxis type="category" dataKey="label" width={160} tickLine={false} axisLine={false} interval={0} tick={<NameTick />} />
          <ReferenceLine x={0} stroke="var(--input)" />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            isAnimationActive={false}
            content={<ChartTooltip series={series} unit={unit} />}
          />
          <Bar dataKey={main!.key} name={main!.label} fill={colorOf(main!, 0)} maxBarSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey={main!.key} position="right" formatter={valueText} fontSize={12} fill="var(--foreground)" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** これより幅が狭いとき(スマートフォンなど)は、棒を長く描けるように、名前を棒の上に書く */
const NARROW_WIDTH = 420;

type EndLabelProps = { x?: number | string; y?: number | string; width?: number | string; height?: number | string; index?: number };

/**
 * 製品や担当者ごとの値を、内訳に分けて比べる横棒。
 * 点の end は棒の先に、note は名前の下に書く。マイナスの値(赤字など)は、0 の線の左側に伸ばす。
 * 合計を読み取ってほしいときは end に合計を渡し、別の値を渡すときは hasScale で目盛りを付ける。
 */
export function BreakdownChart({ title, data, series, unit, hasScale = false }: ChartProps & { hasScale?: boolean }) {
  const [isNarrow, setNarrow] = useState(false);
  if (data.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">この期間のデータはありません。</p>;
  }
  const rowHeight = RANK_HEIGHT + (isNarrow ? 18 : data.some((point) => point.note) ? 10 : 0);
  // 値のない系列の棒は描かれず、マイナスの棒は左に伸びるため、行ごとに、右端になる棒の先に書く
  const endLabel = (row: ChartSeries) => {
    function EndLabel({ x, y, width, height, index }: EndLabelProps) {
      const point = data[index!];
      if (!point?.end || row !== series.findLast(({ key }) => Number(point[key] ?? 0) > 0)) return null;
      const middle = Number(y) + Number(height) / 2;
      return (
        <text x={Number(x) + Number(width) + 6} y={middle} dy="0.35em" fontSize={12} fill="var(--foreground)">
          {point.end}
        </text>
      );
    }
    return EndLabel;
  };
  return (
    <figure aria-label={title}>
      <Legend series={series} />
      <ResponsiveContainer
        width="100%"
        height={data.length * rowHeight + (hasScale ? 32 : 8)}
        onResize={(width) => setNarrow(width < NARROW_WIDTH)}
      >
        <BarChart
          data={data}
          layout="vertical"
          stackOffset="sign"
          margin={{ top: 4, right: hasScale ? 112 : 72, bottom: 4, left: 0 }}
          barCategoryGap="30%"
        >
          {hasScale && <CartesianGrid horizontal={false} stroke="var(--border)" />}
          <XAxis type="number" hide={!hasScale} tickLine={false} axisLine={false} tick={axisText} tickFormatter={tickText} />
          <YAxis
            type="category"
            dataKey="label"
            width={isNarrow ? 1 : 170}
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={<NameTick data={data} isAbove={isNarrow} />}
          />
          <ReferenceLine x={0} stroke="var(--input)" />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            isAnimationActive={false}
            content={<ChartTooltip series={series} unit={unit} />}
          />
          {series.map((row, index) => (
            <Bar
              key={row.key}
              dataKey={row.key}
              name={row.label}
              stackId="stack"
              fill={colorOf(row, index)}
              maxBarSize={isNarrow ? 14 : 18}
              stroke="var(--card)"
              strokeWidth={1}
              isAnimationActive={false}
            >
              <LabelList dataKey={row.key} content={endLabel(row)} />
            </Bar>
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

type LevelChartProps = Omit<ChartProps, "unit"> & {
  /** 測定値の単位など */
  unit: string;
  /** 規格の上限や目標。横線で示す */
  limits?: { value: number; label: string }[];
  /** 割合のように、0 を基準に比べる値で指定する */
  fromZero?: boolean;
};

/** low から high までを、切りのよい間隔で区切る */
function niceTicks(low: number, high: number): number[] {
  if (!(high > low)) return [low, low + 1];
  const rough = (high - low) / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((value) => value * unit).find((value) => value >= rough * 0.999)!;
  const [first, last] = [Math.floor(low / step + 0.001), Math.ceil(high / step - 0.001)];
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(8)));
}

/** 率や測定値のように、高さを読み取る値の推移 */
export function LevelChart({ title, data, series, unit, limits = [], fromZero = false }: LevelChartProps) {
  const values = [
    ...data.flatMap((point) => series.map(({ key }) => point[key]).filter((value) => typeof value === "number")),
    ...limits.map((limit) => limit.value),
  ];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const margin = (high - low || Math.abs(high) || 1) * 0.15;
  const ticks = values.length === 0 ? [0, 1] : fromZero ? niceTicks(0, high) : niceTicks(low - margin, high + margin);
  return (
    <figure aria-label={title}>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={HEIGHT}>
        {/* 線の上に規格や目標の名前を書くため、上を空ける */}
        <LineChart data={data} margin={{ top: limits.length > 0 ? 20 : 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisText} tickMargin={6} interval="equidistantPreserveEnd" />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisText}
            width={60}
            domain={[ticks[0]!, ticks.at(-1)!]}
            ticks={ticks}
            tickFormatter={(value: number) => decimals.format(value)}
          />
          {limits.map((limit) => (
            <ReferenceLine
              key={limit.label}
              y={limit.value}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{ value: limit.label, position: "insideBottomRight", ...axisText }}
            />
          ))}
          <Tooltip
            cursor={{ stroke: "var(--input)" }}
            isAnimationActive={false}
            content={<ChartTooltip series={series} unit={unit} />}
          />
          {series.map(({ key, label }, index) => (
            <Line
              key={key}
              dataKey={key}
              name={label}
              type="linear"
              stroke={COLORS[index]}
              strokeWidth={2}
              dot={{ r: 4, fill: COLORS[index], stroke: "var(--card)", strokeWidth: 2 }}
              activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
