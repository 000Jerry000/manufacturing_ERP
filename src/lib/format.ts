/** 業務日付は常に日本時間で扱う(Vercel などサーバーの時刻帯は UTC のため) */
export const BUSINESS_TIME_ZONE = "Asia/Tokyo";

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dateTimeSecondsFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const longDateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
});

const numberFormat = new Intl.NumberFormat("ja-JP");

/** 2026/12/07 09:30 */
export const formatDateTime = (value: Date) => dateTimeFormat.format(value);

/** 2026/12/07 09:30:15 */
export const formatDateTimeSeconds = (value: Date) => dateTimeSecondsFormat.format(value);

/** 2026年12月7日(月) */
export const formatLongDate = (value: Date) => longDateFormat.format(value);

export const formatCount = (value: number) => numberFormat.format(value);

/** 桁区切りを付ける。小数の誤差を避けるため、数値型には変換しない */
export function formatDecimal(value: { toString(): string }): string {
  const [integer = "0", fraction] = value.toString().split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/** 1,200円 */
export const formatYen = (value: { toString(): string }) => `${formatDecimal(value)}円`;

/** DB の DATE 型(UTC 0 時の Date で届く)を「YYYY-MM-DD」にする */
export const toIsoDate = (value: Date) => value.toISOString().slice(0, 10);

/** 「YYYY-MM-DD」を DATE 型の列に保存する値にする */
export const fromIsoDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: BUSINESS_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** 09:30 */
export const formatTime = (value: Date) => timeFormat.format(value);

/** 分を「8:15」(8 時間 15 分)にする */
export const formatMinutes = (minutes: number) =>
  `${formatCount(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, "0")}`;

/** DATE 型の値を「2026/12/07」で表示する */
export const formatDate = (value: Date) => toIsoDate(value).replaceAll("-", "/");

/** 「YYYY-MM-DD」(日本時間)の 0 時を返す */
export function startOfBusinessDay(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00+09:00`);
}

/** 「YYYY-MM-DD」(日本時間)の翌日 0 時を返す。期間の終端は「未満」で比較する */
export function endOfBusinessDay(isoDate: string): Date {
  return new Date(startOfBusinessDay(isoDate).getTime() + 24 * 60 * 60 * 1000);
}

/** 日本時間の今日を「YYYY-MM-DD」で返す */
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: BUSINESS_TIME_ZONE }).format(now);
}
