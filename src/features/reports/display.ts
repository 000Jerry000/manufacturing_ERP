import { formatYen } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

/** 集計した金額は円未満を四捨五入して表示する */
export const yen = (value: DecimalInput) => formatYen(toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP));

/** グラフの横軸。年が変わる月だけ、年も示す */
export const monthTick = (month: string) =>
  month.endsWith("-01") ? `${month.slice(2, 4)}年1月` : `${Number(month.slice(5))}月`;
