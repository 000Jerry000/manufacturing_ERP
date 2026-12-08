import { formatDecimal, formatYen } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 集計した金額は円未満を四捨五入して表示する */
export const yen = (value: DecimalInput) => formatYen(toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP));

/** グラフの横軸。年が変わる月だけ、年も示す */
export const monthTick = (month: string) =>
  month.endsWith("-01") ? `${month.slice(2, 4)}年1月` : `${Number(month.slice(5))}月`;

/**
 * 数値の列の表示。率や時間を比べやすいように、小数の桁を列の中でそろえる。
 * 材料の数量のように小数の桁が多い列は、そのまま表示する
 */
export function numberFormatter(texts: string[]): (text: string) => string {
  const digits = Math.max(0, ...texts.map((text) => text.split(".")[1]?.length ?? 0));
  return (text) => {
    if (!text) return "–";
    const [integer, fraction = ""] = text.split(".");
    return formatDecimal(digits > 0 && digits <= 2 ? `${integer}.${fraction.padEnd(digits, "0")}` : text);
  };
}

/** 集計した割合(%)。求められないときは「–」にする */
export const percentText = (value: string) => (value ? `${value}%` : "–");
