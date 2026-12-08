import "server-only";
import { CALENDAR_TYPE_LABELS, type CalendarDayInput } from "@/features/calendar/schema";
import type { Prisma } from "@/generated/prisma/client";
import { diffDescriptions, removedDescription } from "@/lib/audit";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { WorkCalendar, datesBetween } from "@/lib/work-calendar";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

const MAX_DAYS = 31;

const describeDay = ({ isWorking, name }: { isWorking: boolean; name: string }) =>
  `${CALENDAR_TYPE_LABELS[isWorking ? "WORKING" : "HOLIDAY"]}「${name}」`;

export async function loadCalendar(tx: Prisma.TransactionClient): Promise<WorkCalendar> {
  const rows = await tx.calendarDay.findMany();
  return new WorkCalendar(new Map(rows.map((row) => [toIsoDate(row.date), row.isWorking])));
}

export async function listCalendarDays(year: number) {
  return db.calendarDay.findMany({
    where: { date: { gte: fromIsoDate(`${year}-01-01`), lte: fromIsoDate(`${year}-12-31`) } },
    orderBy: { date: "asc" },
  });
}

export async function saveCalendarDays(context: ServiceContext, input: CalendarDayInput) {
  const to = input.to || input.from;
  if (to < input.from) {
    const message = "開始日以降の日付を入力してください。";
    throw new BusinessError(message, { to: message });
  }
  const dates = datesBetween(input.from, to);
  if (dates.length > MAX_DAYS) {
    throw new BusinessError(`一度に登録できるのは${MAX_DAYS}日までです。`);
  }
  const isWorking = input.type === "WORKING";
  // 例年の休業日を何度登録しても、あとから登録した内容になる
  await db.$transaction(async (tx) => {
    const before = await tx.calendarDay.findMany({
      where: { date: { gte: fromIsoDate(input.from), lte: fromIsoDate(to) } },
    });
    const registered = new Map(before.map((row) => [toIsoDate(row.date), describeDay(row)]));
    for (const isoDate of dates) {
      const date = fromIsoDate(isoDate);
      await tx.calendarDay.upsert({
        where: { date },
        create: { date, isWorking, name: input.name },
        update: { isWorking, name: input.name },
      });
    }
    const period = dates.length === 1 ? input.from : `${input.from}〜${to}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "calendar",
      entityId: dates.length === 1 ? input.from : `${input.from}/${to}`,
      entityLabel: `${period} ${input.name}`,
      summary: `${period} を${CALENDAR_TYPE_LABELS[input.type]}「${input.name}」として登録しました`,
      changes: diffDescriptions(
        Object.fromEntries(registered),
        Object.fromEntries(dates.map((isoDate) => [isoDate, describeDay({ isWorking, name: input.name })])),
      ),
    });
  });
}

export async function removeCalendarDay(context: ServiceContext, isoDate: string) {
  await db.$transaction(async (tx) => {
    const date = fromIsoDate(isoDate);
    const row = await tx.calendarDay.findUnique({ where: { date } });
    if (!row) return;
    await tx.calendarDay.delete({ where: { date } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "calendar",
      entityId: isoDate,
      entityLabel: `${isoDate} ${row.name}`,
      summary: `${isoDate} の${row.isWorking ? "出勤日" : "休業日"}「${row.name}」を削除しました`,
      changes: removedDescription({ [isoDate]: describeDay(row) }),
    });
  });
}
