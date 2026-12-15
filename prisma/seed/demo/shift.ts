const LUNCH_START = 12 * 60;
const LUNCH_END = 13 * 60;
export const LUNCH_MINUTES = LUNCH_END - LUNCH_START;

/** 0 時からの分を「HH:MM」にする */
export const clockText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** 作業者 1 人の 1 日。記録する時間が重ならないよう、昼休みを除いて、前の作業に続けて割り当てる */
export class Shift {
  /** 作業と作業の間に空いた時間 */
  private readonly gaps: Shift[] = [];

  /** minute は作業を始められる時刻、end は作業を終える時刻 */
  constructor(
    private minute: number,
    private readonly end: number,
  ) {}

  private startFrom(earliest: number) {
    const start = Math.max(this.minute, earliest);
    return start >= LUNCH_START && start < LUNCH_END ? LUNCH_END : start;
  }

  /** earliest より前に始められない作業に使える、残りの時間(分) */
  free(earliest: number) {
    const start = this.startFrom(earliest);
    const lunch = start < LUNCH_START ? Math.max(0, Math.min(this.end, LUNCH_END) - LUNCH_START) : 0;
    return Math.max(0, this.end - start - lunch);
  }

  /** 作業する時刻を調べる。割り当てるには take を使う */
  plan(minutes: number, earliest: number) {
    const start = this.startFrom(earliest);
    const breakMinutes = start < LUNCH_START && start + minutes > LUNCH_START ? LUNCH_MINUTES : 0;
    return { start, end: start + minutes + breakMinutes, breakMinutes };
  }

  take(minutes: number, earliest: number) {
    const times = this.plan(minutes, earliest);
    if (times.start > this.minute) this.gaps.push(new Shift(this.minute, times.start));
    this.minute = times.end;
    return times;
  }

  /** まだ割り当てていない時間。作業の間と、最後の作業のあとに分ける */
  spare(): Shift[] {
    return [...this.gaps, new Shift(this.minute, this.end)];
  }
}
