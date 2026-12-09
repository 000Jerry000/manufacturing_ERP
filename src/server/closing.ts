import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { BusinessError } from "@/server/context";

/**
 * 月次締め。締めた月の日付の取引は、登録も取消もできない。
 * 締めと解除は排他ロックを、取引の登録は共有ロックを取るため、締めている途中に、その月の取引は入らない。
 */

/** 締めと取引の登録を、互いに待たせるためのロック */
export const lockClosing = (tx: Prisma.TransactionClient, mode: "shared" | "exclusive") =>
  mode === "shared"
    ? tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('monthly_closings'))`
    : tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('monthly_closings'))`;

/** 月(YYYY-MM)の末日 */
export const lastDayOfMonth = (month: string) => {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const next = value === 12 ? `${year + 1}-01` : `${year}-${String(value + 1).padStart(2, "0")}`;
  return addCalendarDays(`${next}-01`, -1);
};

export const monthLabel = (month: string) => {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return `${year}年${value}月`;
};

/** 締めを済ませた最後の日。締めていなければ null */
export async function closedThrough(tx: Prisma.TransactionClient): Promise<string | null> {
  const latest = await tx.monthlyClosing.findFirst({ orderBy: { month: "desc" }, select: { month: true } });
  return latest ? lastDayOfMonth(toIsoDate(latest.month).slice(0, 7)) : null;
}

/**
 * 締めた月の日付の取引を断る。subject は「出荷」「入金」など、断る取引の名前。
 * 赤伝や戻しで元の日付を使う取引も、ここで断る。今の月の取引として訂正してもらう。
 */
export async function assertOpenPeriod(tx: Prisma.TransactionClient, dates: (string | Date)[], subject: string) {
  if (dates.length === 0) return;
  await lockClosing(tx, "shared");
  const through = await closedThrough(tx);
  if (!through) return;
  const earliest = dates.map((date) => (typeof date === "string" ? date : toIsoDate(date))).toSorted()[0]!;
  if (earliest > through) return;
  throw new BusinessError(
    `${monthLabel(through.slice(0, 7))}までは月次締めを済ませているため、${formatDate(fromIsoDate(earliest))}の${subject}は登録・取消できません。` +
      `${formatDate(fromIsoDate(addCalendarDays(through, 1)))}以降の日付で登録するか、経理の担当者に締めの解除を依頼してください。`,
  );
}
