import { addCalendarDays } from "@/lib/work-calendar";

type Operation = {
  name: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string | null;
  /** まだ終わっていなければ null */
  actualEnd: string | null;
};

export type ActualBar = { start: string; end: string; label: string; title: string; isLate: boolean };

/**
 * 工程の実績を、1 段に重ならずに並ぶ帯にする。
 * 同じ日に 2 つの工程を行うことがあるため、前の帯に収まる工程はまとめ、はみ出す工程は前の帯の翌日から描く。
 * 実際の日付は、帯の説明に残す。
 */
export function actualBars(operations: Operation[], today: string): ActualBar[] {
  const bars: ActualBar[] = [];
  const started = operations
    .filter((row) => row.actualStart !== null)
    .map((row) => ({ ...row, start: row.actualStart!, end: row.actualEnd ?? maxDate(row.actualStart!, today) }));
  for (const row of started) {
    const isLate = row.end > row.plannedEnd;
    const title = `${row.name}の実績: ${row.start}〜${row.actualEnd ?? "(作業中)"}${isLate ? "、予定より遅れ" : ""}`;
    const previous = bars.at(-1);
    if (previous && row.end <= previous.end) {
      previous.label += `・${row.name}`;
      previous.title += `\n${title}`;
      previous.isLate ||= isLate;
      continue;
    }
    const start = previous && row.start <= previous.end ? addCalendarDays(previous.end, 1) : row.start;
    bars.push({ start, end: row.end, label: row.name, title, isLate });
  }
  return bars;
}

const maxDate = (a: string, b: string) => (a > b ? a : b);
