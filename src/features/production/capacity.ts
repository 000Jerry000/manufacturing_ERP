import "server-only";
import { listProcessLoads, workingDatesOf } from "@/features/production/queries";
import { OPEN_PRODUCTION_STATUSES } from "@/features/production/schema";
import type { Prisma } from "@/generated/prisma/client";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import type { WorkCalendar } from "@/lib/work-calendar";
import { db } from "@/server/db";

/** 呼び出し側で productionPlans.view か productionOrders.view を確認してから使うこと */

/** 負荷を見る期間(稼働日) */
export const CAPACITY_DAYS = 10;
/** この負荷率を超えて最も忙しい工程を、ボトルネックとする(%) */
const BOTTLENECK_PERCENT = 80;

const percentOf = (minutes: number, capacity: number) => (capacity > 0 ? Math.round((minutes / capacity) * 100) : 0);

/**
 * これから 10 稼働日の、工程ごとの能力と仕事の量。
 * 予定の時間から、作業した時間を引いた残りで数える。予定の日を過ぎた仕事は、期間の中で片付けるものとして加える。
 * 日ごとの負荷も同じ残りの時間で数え、合計と日ごとの山の数字をそろえる(予定の日を過ぎた仕事は、日を決められないため、合計にだけ入れる)。
 */
export async function getCapacityOutlook(today: string, calendar: WorkCalendar) {
  const from = calendar.align(today, 1);
  const to = calendar.shift(from, CAPACITY_DAYS - 1);
  const [processes, operations] = await Promise.all([
    db.process.findMany({
      where: { isOutsourced: false, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    }),
    db.productionOrderOperation.findMany({
      where: {
        isOutsourced: false,
        status: { not: "COMPLETED" },
        plannedStart: { lte: fromIsoDate(to) },
        productionOrder: { status: { in: [...OPEN_PRODUCTION_STATUSES] } },
      },
      select: {
        processId: true,
        plannedMinutes: true,
        plannedStart: true,
        plannedEnd: true,
        workLogs: { where: { cancelledAt: null }, select: { minutes: true } },
      },
    }),
  ]);
  const rows = processes.map((process) => {
    let overdueMinutes = 0;
    let plannedMinutes = 0;
    const byDate = new Map<string, number>();
    for (const operation of operations.filter((row) => row.processId === process.id)) {
      const spent = operation.workLogs.reduce((total, log) => total + (log.minutes ?? 0), 0);
      const remaining = Math.max(operation.plannedMinutes.toNumber() - spent, 0);
      const start = toIsoDate(operation.plannedStart);
      const end = toIsoDate(operation.plannedEnd);
      if (end < from) {
        overdueMinutes += remaining;
        continue;
      }
      // 期間の終わりをまたぐ仕事は、期間に入る日の割合だけを数える
      const dates = workingDatesOf(start < from ? from : start, end, calendar);
      for (const date of dates.filter((value) => value <= to)) {
        plannedMinutes += remaining / dates.length;
        byDate.set(date, (byDate.get(date) ?? 0) + remaining / dates.length);
      }
    }
    const capacityMinutes = process.dailyCapacityMinutes * CAPACITY_DAYS;
    const daily = [...byDate].map(([date, minutes]) => ({
      date,
      percent: percentOf(minutes, process.dailyCapacityMinutes),
    }));
    return {
      id: process.id,
      name: process.name,
      dailyCapacityMinutes: process.dailyCapacityMinutes,
      capacityMinutes,
      overdueMinutes: Math.round(overdueMinutes),
      plannedMinutes: Math.round(plannedMinutes),
      percent: percentOf(overdueMinutes + plannedMinutes, capacityMinutes),
      /** 1 日の能力を超える日。早い順 */
      overDates: daily
        .filter((row) => row.percent > 100)
        .map((row) => row.date)
        .toSorted(),
      peak: daily.toSorted((a, b) => b.percent - a.percent || a.date.localeCompare(b.date))[0] ?? null,
    };
  });
  const busiest = rows.toSorted((a, b) => b.percent - a.percent)[0];
  const bottleneckId = busiest && busiest.percent >= BOTTLENECK_PERCENT ? busiest.id : null;
  return { from, to, rows: rows.map((row) => ({ ...row, isBottleneck: row.id === bottleneckId })) };
}

export type CapacityRow = Awaited<ReturnType<typeof getCapacityOutlook>>["rows"][number];

type PlannedOperation = Pick<
  Prisma.ProductionOrderOperationUncheckedCreateWithoutProductionOrderInput,
  "processId" | "isOutsourced" | "plannedMinutes"
> & { plannedStart: Date; plannedEnd: Date };

/** これから登録する計画を加えたときの、工程ごとの最も高い負荷率と、能力を超える日 */
export async function checkCapacity(operations: PlannedOperation[], calendar: WorkCalendar, excludeOrderId?: string) {
  const loads = await listProcessLoads(
    toIsoDate(operations[0]!.plannedStart),
    toIsoDate(operations.at(-1)!.plannedEnd),
    calendar,
    excludeOrderId,
  );
  return operations.map((operation) => {
    const load = loads.find((row) => row.id === operation.processId);
    if (operation.isOutsourced || !load) return { peakPercent: null, overDates: [] };
    const dates = workingDatesOf(toIsoDate(operation.plannedStart), toIsoDate(operation.plannedEnd), calendar);
    const own = Number(operation.plannedMinutes) / dates.length;
    const days = dates.map((date) => ({
      date,
      percent: percentOf((load.minutes.get(date) ?? 0) + own, load.dailyCapacityMinutes),
    }));
    return {
      peakPercent: Math.max(...days.map((day) => day.percent)),
      overDates: days.filter((day) => day.percent > 100).map((day) => day.date),
    };
  });
}
