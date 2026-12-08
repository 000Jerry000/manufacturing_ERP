import { addMonths } from "@/lib/work-calendar";

/**
 * 日付・月・時刻・数値の入力欄で、打ち込んだ文字を読み取る規則。
 * 読み取れないときは null を返す。入力欄は打ち込んだ文字をそのまま渡すので、検証でエラーになる。
 */

/** 全角の数字や記号を半角にそろえる */
const half = (text: string) => text.normalize("NFKC").trim();

const pad = (value: string | number) => String(value).padStart(2, "0");

/** 実在する日だけを「YYYY-MM-DD」で返す */
function isoDateOf(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso || year < 1900 ? null : iso;
}

/**
 * 「2026/12/8」「2026-12-08」「20261208」「2026年12月8日」を読み取る。
 * 年を省いた「12/8」「1208」は、今日と同じ年の日付にする。
 */
export function parseDateText(text: string, today: string): string | null {
  const value = half(text).replace(/[年月.-]/g, "/").replace(/日$/, "");
  const thisYear = today.slice(0, 4);
  const compact = /^(\d{4})?(\d{2})(\d{2})$/.exec(value);
  const parts = compact ?? /^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})$/.exec(value);
  return parts && isoDateOf(Number(parts[1] ?? thisYear), Number(parts[2]), Number(parts[3]));
}

/** 「2026/12」「202612」「2026年12月」を「YYYY-MM」にする。年を省くと、今日と同じ年にする */
export function parseMonthText(text: string, today: string): string | null {
  const value = half(text).replace(/[年.-]/g, "/").replace(/月$/, "");
  const parts = /^(\d{4})(\d{2})$/.exec(value) ?? /^(?:(\d{4})\/)?(\d{1,2})$/.exec(value);
  if (!parts) return null;
  const month = Number(parts[2]);
  return month >= 1 && month <= 12 ? `${parts[1] ?? today.slice(0, 4)}-${pad(month)}` : null;
}

/** 「8:30」「830」「0830」「8時30分」「8時」を「HH:MM」にする */
export function parseTimeText(text: string): string | null {
  const value = half(text).replace(/時$/, ":00").replace("時", ":").replace(/分$/, "");
  const parts = /^(\d{1,2}):(\d{2})$/.exec(value) ?? /^(\d{1,2})(\d{2})$/.exec(value);
  if (!parts || Number(parts[1]) > 23 || Number(parts[2]) > 59) return null;
  return `${pad(parts[1]!)}:${parts[2]}`;
}

/** 全角と桁区切りを除く。小数の誤差を避けるため、数値には変換しない */
export const plainNumber = (text: string) => half(text).replaceAll(",", "");

/** 入力していないときの表示に、桁区切りを付ける。数値として読めない文字は、そのまま返す */
export function groupedNumber(text: string): string {
  const parts = /^(-?)(\d+)(\.\d*)?$/.exec(text);
  return parts ? `${parts[1]}${parts[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${parts[3] ?? ""}` : text;
}

/** 「YYYY-MM-DD」と「YYYY-MM」の表示。読み取れなかった文字は、そのまま返す */
export const slashed = (iso: string) => (/^\d{4}-\d{2}(-\d{2})?$/.test(iso) ? iso.replaceAll("-", "/") : iso);

/** カレンダーに並べる日。日曜日から始まる週の単位で、前後の月の日も含む */
export function calendarWeeks(month: string): string[][] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(`${addMonths(month, 1)}-01T00:00:00Z`).getTime() - first.getTime();
  const lead = first.getUTCDay();
  const weeks = Math.ceil((days / 86_400_000 + lead) / 7);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, day) =>
      new Date(first.getTime() + (week * 7 + day - lead) * 86_400_000).toISOString().slice(0, 10),
    ),
  );
}
