import { addCalendarDays, addMonths, monthRange } from "@/lib/work-calendar";

/**
 * 有給休暇の付与と残日数の計算。日数は 0.5 日単位のため、整数にそろえて計算しなくても誤差は出ない。
 * - 付与から 2 年で消滅する
 * - 期限の近いものから使う
 */

/** 入社からの月数と、週 5 日以上勤務する人に付与する日数 */
const STATUTORY_GRANTS = [
  [6, 10],
  [18, 11],
  [30, 12],
  [42, 14],
  [54, 16],
  [66, 18],
  [78, 20],
] as const;

/** 1 年に 5 日は必ず取得する対象になる付与日数 */
export const OBLIGATION_GRANT_DAYS = 10;
export const OBLIGATION_DAYS = 5;

/** count か月後の同じ日。その月にない日なら、月の末日にする */
export function addMonthsToDate(isoDate: string, count: number): string {
  const month = addMonths(isoDate.slice(0, 7), count);
  const last = monthRange(month).to;
  const date = `${month}-${isoDate.slice(8)}`;
  return date < last ? date : last;
}

/** 使える最後の日 */
export const expiryOf = (grantedOn: string) => addCalendarDays(addMonthsToDate(grantedOn, 24), -1);

/** 入社日から、until までに付与する日と日数。6 年半を過ぎても、毎年 20 日を付与する */
export function statutoryGrants(hireDate: string, until: string): { grantedOn: string; days: number }[] {
  const grants: { grantedOn: string; days: number }[] = [];
  for (let index = 0; ; index++) {
    const [months, days] = STATUTORY_GRANTS[index] ?? [6 + index * 12, 20];
    const grantedOn = addMonthsToDate(hireDate, months);
    if (grantedOn > until) return grants;
    grants.push({ grantedOn, days });
  }
}

/** 次に付与する日と日数 */
export function nextStatutoryGrant(hireDate: string, after: string) {
  const until = addMonthsToDate(after > hireDate ? after : hireDate, 12);
  return statutoryGrants(hireDate, until).find((row) => row.grantedOn > after) ?? null;
}

type Grant = { id: string; grantedOn: string; expiresOn: string; days: number };
type Use = { date: string; days: number };

export type GrantBalance = Grant & { used: number; remaining: number; isExpired: boolean };

/**
 * 付与ごとの残日数。取得した日に使える付与のうち、期限の近いものから差し引く。
 * shortage は、どの付与からも差し引けなかった日数。
 */
export function leaveBalance(grants: Grant[], uses: Use[], today: string) {
  const rows = grants
    .map((grant) => ({ ...grant, used: 0 }))
    .sort((a, b) => (a.expiresOn < b.expiresOn ? -1 : a.expiresOn > b.expiresOn ? 1 : a.grantedOn < b.grantedOn ? -1 : 1));
  let shortage = 0;
  for (const use of uses.toSorted((a, b) => (a.date < b.date ? -1 : 1))) {
    let rest = use.days;
    for (const grant of rows) {
      if (rest === 0) break;
      if (use.date < grant.grantedOn || use.date > grant.expiresOn) continue;
      const days = Math.min(rest, grant.days - grant.used);
      grant.used += days;
      rest -= days;
    }
    shortage += rest;
  }
  const balances: GrantBalance[] = rows.map((row) => ({
    ...row,
    remaining: row.days - row.used,
    isExpired: row.expiresOn < today,
  }));
  return {
    grants: balances,
    shortage,
    /** 今日の時点で使える日数。先の日付に予定している分は、差し引いてある */
    remaining: balances
      .filter((row) => !row.isExpired && row.grantedOn <= today)
      .reduce((total, row) => total + row.remaining, 0),
  };
}

/**
 * 年 5 日の取得の状況。10 日以上を付与した日から 1 年の間に取得した日数を数える。
 * 対象になる付与がなければ null
 */
export function leaveObligation(grants: Pick<Grant, "grantedOn" | "days">[], uses: Use[], today: string) {
  const grant = grants
    .filter((row) => row.days >= OBLIGATION_GRANT_DAYS && row.grantedOn <= today)
    .toSorted((a, b) => (a.grantedOn < b.grantedOn ? 1 : -1))[0];
  if (!grant) return null;
  const deadline = addCalendarDays(addMonthsToDate(grant.grantedOn, 12), -1);
  if (deadline < today) return null;
  const taken = uses
    .filter((use) => use.date >= grant.grantedOn && use.date <= deadline)
    .reduce((total, use) => total + use.days, 0);
  return { from: grant.grantedOn, deadline, taken, rest: Math.max(0, OBLIGATION_DAYS - taken) };
}
