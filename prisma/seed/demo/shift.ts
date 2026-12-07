const LUNCH_START = 12 * 60;
const LUNCH_END = 13 * 60;
export const LUNCH_MINUTES = LUNCH_END - LUNCH_START;

/** 0 時からの分を「HH:MM」にする */
export const clockText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** 作業者 1 人の 1 日。記録する時間が重ならないよう、昼休みを除いて、前の作業に続けて割り当てる */
export class Shift {
  private readonly end: number;

  /** minute は作業を始められる時刻、minutes は 1 日に作業できる時間 */
  constructor(
    private minute: number,
    minutes: number,
  ) {
    this.end = minutes > 0 ? minute + minutes + LUNCH_MINUTES : minute;
  }

  private startFrom(earliest: number) {
    const start = Math.max(this.minute, earliest);
    return start >= LUNCH_START && start < LUNCH_END ? LUNCH_END : start;
  }

  /** earliest より前に始められない作業に使える、残りの時間(分) */
  free(earliest: number) {
    const start = this.startFrom(earliest);
    return Math.max(0, this.end - start - (start < LUNCH_START ? LUNCH_MINUTES : 0));
  }

  take(minutes: number, earliest: number) {
    const start = this.startFrom(earliest);
    const breakMinutes = start < LUNCH_START && start + minutes > LUNCH_START ? LUNCH_MINUTES : 0;
    this.minute = start + minutes + breakMinutes;
    return { start, end: this.minute, breakMinutes };
  }
}
