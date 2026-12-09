import type { StandardDetail, StandardItemRow } from "@/features/inspection-standards/queries";
import { SAMPLING_LABELS } from "@/features/inspection-standards/schema";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatDecimal } from "@/lib/format";

type Limits = { lowerLimit: { toString(): string } | null; upperLimit: { toString(): string } | null; unit: string };

/** 規格の範囲。片側だけの規格は「以上」「以下」で示す */
export function limitsText({ lowerLimit, upperLimit, unit }: Limits): string {
  if (lowerLimit && upperLimit) return `${formatDecimal(lowerLimit)}〜${formatDecimal(upperLimit)}${unit}`;
  if (lowerLimit) return `${formatDecimal(lowerLimit)}${unit}以上`;
  return upperLimit ? `${formatDecimal(upperLimit)}${unit}以下` : "";
}

export const samplingText = (row: Pick<StandardDetail, "sampling" | "sampleSize" | "item">) =>
  row.sampleSize
    ? `${SAMPLING_LABELS[row.sampling]}(${formatDecimal(row.sampleSize)}${row.item.unit})`
    : SAMPLING_LABELS[row.sampling];

export const standardTarget = (row: Pick<StandardDetail, "type" | "process">) =>
  [INSPECTION_TYPE_LABELS[row.type], row.process?.name].filter(Boolean).join(" / ");

export const standardLabel = (row: Pick<StandardDetail, "item" | "type" | "process" | "revision">) =>
  `${row.item.code} ${row.item.name} ${standardTarget(row)} 第${row.revision}版`;

const HEADER_COLUMNS: readonly Column<Omit<StandardDetail, "items">>[] = [
  ["品目コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["検査の種類", (row) => INSPECTION_TYPE_LABELS[row.type]],
  ["工程", (row) => row.process?.name ?? ""],
  ["版", (row) => String(row.revision), "number"],
  ["状態", (row) => (row.retiredAt ? "旧版・使用停止" : "使用中")],
  ["検査の方法", samplingText],
  ["合格とする不良率(%)", (row) => row.allowedDefectRate.toString(), "number"],
  ["改訂の内容", (row) => row.notes],
  ["登録日", (row) => businessToday(row.createdAt).replaceAll("-", "/")],
];

export const STANDARD_ITEM_COLUMNS: readonly Column<StandardItemRow>[] = [
  ...HEADER_COLUMNS.map(
    ([label, value, type]): Column<StandardItemRow> => [label, (row) => value(row.standard), type],
  ),
  ["順", ({ item }) => String(item.lineNumber), "number"],
  ["検査項目", ({ item }) => item.name],
  ["測定の方法", ({ item }) => item.method],
  ["下限", ({ item }) => item.lowerLimit?.toString() ?? "", "number"],
  ["上限", ({ item }) => item.upperLimit?.toString() ?? "", "number"],
  ["単位", ({ item }) => item.unit],
  ["合格の基準", ({ item }) => item.criteria],
];

/** 監査ログには、検査項目も 1 行ずつ残す */
export const describeStandard = (row: StandardDetail): Record<string, string> => ({
  ...Object.fromEntries(HEADER_COLUMNS.map(([label, value]) => [label, value(row)])),
  ...Object.fromEntries(
    row.items.map((item) => [
      `項目${item.lineNumber}`,
      [item.name, item.method, limitsText(item), item.criteria].filter(Boolean).join(" / "),
    ]),
  ),
});
