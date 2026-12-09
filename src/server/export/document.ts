import { type Column, isNumeric } from "@/lib/audit";
import { formatDecimal } from "@/lib/format";

/** Excel と PDF に共通する、出力の中身。CSV は、ほかのシステムで読み込めるように表だけを出力する */

export type ExportTable<Row = never> = {
  title: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  /** 合計の行。列と同じ順に並べた値 */
  total?: readonly string[] | null;
};

export type ExportDocument = {
  title: string;
  /** 集計した期間や絞り込みなど、数字の読み方を決める条件 */
  conditions: readonly string[];
  /** 帳票の始めに示す主な数字 */
  summary?: readonly { label: string; value: string; note?: string }[];
  tables: readonly PreparedTable[];
};

type ColumnKind = "text" | "date" | "number" | "yen";

export type PreparedColumn = {
  label: string;
  kind: ColumnKind;
  /** 数値の列でそろえる、小数の桁数 */
  digits: number;
  /** 半角を 1、全角を 2 とした、もっとも長い行の幅 */
  width: number;
};

export type PreparedTable = {
  title: string;
  columns: PreparedColumn[];
  rows: string[][];
  total: readonly string[] | null;
};

const DATE = /^\d{4}\/\d{2}\/\d{2}$/;

/** 率や時間は桁をそろえる。材料の数量や単価のように桁の多い列は、必要な桁だけを表示する */
const MAX_ALIGNED_DIGITS = 2;

export const textWidth = (text: string) =>
  Array.from(text).reduce((total, char) => total + (/[ -~。-゚]/.test(char) ? 1 : 2), 0);

const longestLine = (text: string) => Math.max(...text.split("\n").map(textWidth));

/** 金額の単位は値に付けるので、見出しの「(円)」は省く */
const headingOf = (label: string, kind: ColumnKind) => (kind === "yen" ? label.replace(/\(円\)$/, "") : label);

/** 列の種類、桁数、幅を決め、値を文字列にする */
export function prepareTable<Row>({ title, columns, rows, total = null }: ExportTable<Row>): PreparedTable {
  const body = rows.map((row) => columns.map(([, value]) => value(row)));
  return {
    title,
    rows: body,
    total,
    columns: columns.map(([label, , type], index) => {
      const values = [...body, ...(total ? [total] : [])].map((row) => row[index]!);
      const filled = values.filter((value) => value !== "");
      const kind: ColumnKind = isNumeric(type)
        ? type
        : filled.length > 0 && filled.every((value) => DATE.test(value))
          ? "date"
          : "text";
      const digits = isNumeric(type) ? Math.max(0, ...filled.map((value) => value.split(".")[1]?.length ?? 0)) : 0;
      const column = { label: headingOf(label, kind), kind, digits };
      return {
        ...column,
        width: Math.max(textWidth(column.label), ...filled.map((value) => longestLine(displayCell({ ...column, width: 0 }, value)))),
      };
    }),
  };
}

/** PDF に印刷する値。金額は「¥1,200」、負の金額は「-¥1,200」にする */
export function displayCell({ kind, digits }: PreparedColumn, value: string): string {
  if (value === "" || (kind !== "number" && kind !== "yen")) return value;
  const isNegative = value.startsWith("-");
  const [integer = "0", fraction = ""] = value.replace("-", "").split(".");
  const aligned =
    digits > 0 && digits <= MAX_ALIGNED_DIGITS ? `${integer}.${fraction.padEnd(digits, "0")}` : value.replace("-", "");
  return `${isNegative ? "-" : ""}${kind === "yen" ? "¥" : ""}${formatDecimal(aligned)}`;
}

/** Excel の表示形式。画面や PDF と同じ見え方にする */
export function excelFormat({ kind, digits }: PreparedColumn, value: string): string {
  const own = value.split(".")[1]?.length ?? 0;
  // 「#,##0.####」は整数に「1,200.」と小数点だけを残すため、値ごとに必要な桁を指定する
  const places = digits <= MAX_ALIGNED_DIGITS ? digits : own;
  const number = `#,##0${places > 0 ? `.${"0".repeat(places)}` : ""}`;
  return kind === "yen" ? `"¥"${number};-"¥"${number}` : number;
}
