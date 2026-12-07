import "server-only";
import { assessDelay, toSteps } from "@/features/production/delay";
import { type ProductionOrderRow, listOpenProductionOrders } from "@/features/production/queries";
import { actualPercent, plannedPercent } from "@/features/production/schedule";
import type { ProgressListParams } from "@/features/production-progress/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, endOfBusinessDay, fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { type WorkCalendar, addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";

/** 呼び出し側で productionOrders.view を確認してから使うこと */

type DailyRow = { date: Date; planned: Prisma.Decimal; actual: Prisma.Decimal };

/**
 * 日ごとの出来高と計画。製品の数え方(個・台)は区別せず、合計の数で表す。
 *
 * - 出来高: 最後の工程の良品数。社内の工程は作業日、外注の工程は入荷日で数える
 * - 計画: 完了予定日がその日の、計画と製造指示の製造数
 */
export async function dailyOutput(from: string, to: string, department = "ALL") {
  const departmentId = department === "ALL" ? null : department;
  const rows = await db.$queryRaw<DailyRow[]>`
    WITH orders AS (
      SELECT id, quantity, planned_end FROM production_orders
      WHERE status <> 'CANCELLED' AND (${departmentId}::uuid IS NULL OR department_id = ${departmentId}::uuid)
    ),
    last_operations AS (
      SELECT DISTINCT ON (op.production_order_id) op.id
      FROM production_order_operations op JOIN orders o ON o.id = op.production_order_id
      ORDER BY op.production_order_id, op.sequence DESC
    ),
    output AS (
      SELECT w.work_date AS date, w.good_quantity AS quantity
      FROM work_logs w JOIN last_operations l ON l.id = w.operation_id
      WHERE w.cancelled_at IS NULL AND w.work_date BETWEEN ${from}::date AND ${to}::date
      UNION ALL
      SELECT r.receipt_date, rl.accepted_quantity
      FROM goods_receipt_lines rl
      JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
      JOIN purchase_order_lines pl ON pl.id = rl.purchase_order_line_id
      JOIN last_operations l ON l.id = pl.operation_id
      WHERE r.receipt_date BETWEEN ${from}::date AND ${to}::date
    ),
    days AS (
      SELECT date, 0 AS planned, quantity AS actual FROM output
      UNION ALL
      SELECT planned_end, quantity, 0 FROM orders WHERE planned_end BETWEEN ${from}::date AND ${to}::date
    )
    SELECT date, SUM(planned) AS planned, SUM(actual) AS actual FROM days GROUP BY date ORDER BY date`;
  return rows.map((row) => ({
    date: toIsoDate(row.date),
    planned: row.planned.toNumber(),
    actual: row.actual.toNumber(),
  }));
}

/** 期間のすべての稼働日と、出来高か計画のある休業日を並べる */
export async function outputByDay(from: string, to: string, calendar: WorkCalendar, department = "ALL") {
  const rows = new Map((await dailyOutput(from, to, department)).map((row) => [row.date, row]));
  const days: { date: string; planned: number; actual: number }[] = [];
  for (let date = from; date <= to; date = addCalendarDays(date, 1)) {
    const row = rows.get(date);
    if (row || calendar.isWorking(date)) days.push(row ?? { date, planned: 0, actual: 0 });
  }
  return days;
}

/** 工程ごとの、期間の予定と実績 */
export async function processResults(from: string, to: string, department = "ALL") {
  const productionOrder: Prisma.ProductionOrderWhereInput = {
    status: { notIn: ["PLANNED", "CANCELLED"] },
    ...(department !== "ALL" && { departmentId: department }),
  };
  const [processes, planned, completed, logs] = await Promise.all([
    db.process.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    // 期間に終わる予定だった工程
    db.productionOrderOperation.findMany({
      where: { plannedEnd: { gte: fromIsoDate(from), lte: fromIsoDate(to) }, productionOrder },
      select: { processId: true, plannedEnd: true, completedAt: true },
    }),
    // 期間に終わった工程
    db.productionOrderOperation.findMany({
      where: {
        status: "COMPLETED",
        completedAt: { gte: startOfBusinessDay(from), lt: endOfBusinessDay(to) },
        productionOrder,
      },
      select: {
        processId: true,
        plannedMinutes: true,
        goodQuantity: true,
        defectQuantity: true,
        workLogs: { where: { cancelledAt: null }, select: { minutes: true } },
      },
    }),
    db.workLog.findMany({
      where: { cancelledAt: null, minutes: null, operation: { productionOrder } },
      select: { operation: { select: { processId: true } } },
    }),
  ]);
  return processes
    .map((process) => {
      const due = planned.filter((row) => row.processId === process.id);
      const done = completed.filter((row) => row.processId === process.id);
      const good = done.reduce((total, row) => total + row.goodQuantity.toNumber(), 0);
      const defect = done.reduce((total, row) => total + row.defectQuantity.toNumber(), 0);
      return {
        id: process.id,
        name: process.name,
        isOutsourced: process.isOutsourced,
        /** 期間に終わる予定だった件数と、そのうち予定日までに終わった件数 */
        due: due.length,
        onTime: due.filter((row) => row.completedAt && businessToday(row.completedAt) <= toIsoDate(row.plannedEnd)).length,
        completed: done.length,
        good,
        defect,
        defectPercent: good + defect > 0 ? (defect / (good + defect)) * 100 : 0,
        plannedMinutes: Math.round(done.reduce((total, row) => total + row.plannedMinutes.toNumber(), 0)),
        actualMinutes: done.reduce(
          (total, row) => total + row.workLogs.reduce((minutes, log) => minutes + (log.minutes ?? 0), 0),
          0,
        ),
        running: logs.filter((log) => log.operation.processId === process.id).length,
      };
    })
    .filter((row) => row.due > 0 || row.completed > 0 || row.running > 0);
}

export type ProcessResult = Awaited<ReturnType<typeof processResults>>[number];

/** 製造指示に、予定と実際の進み具合、遅れの見込みを加える */
export function withProgress(order: ProductionOrderRow, today: string, calendar: WorkCalendar) {
  const steps = toSteps(order.operations);
  const actual = actualPercent(steps, order.quantity);
  const planned = plannedPercent(steps, today, calendar);
  return { ...order, actual, planned, gap: actual - planned, delay: assessDelay(order, today, calendar) };
}

export type ProgressRow = ReturnType<typeof withProgress>;

const ON_FLOOR = ["RELEASED", "IN_PROGRESS", "INSPECTION"];

async function listProgressRows(
  { q, department, state, sort, dir }: ProgressListParams,
  today: string,
  calendar: WorkCalendar,
) {
  const text = q.normalize("NFKC").toLowerCase();
  const sign = dir === "asc" ? 1 : -1;
  return (await listOpenProductionOrders(department))
    .filter((order) => ON_FLOOR.includes(order.status))
    .filter((order) =>
      [order.number, order.item.code, order.item.name, order.salesOrderLine?.salesOrder.customer.name ?? ""].some(
        (value) => value.normalize("NFKC").toLowerCase().includes(text),
      ),
    )
    .map((order) => withProgress(order, today, calendar))
    .filter((order) => (state === "BEHIND" ? order.gap < 0 : state === "DELAYED" ? !!order.delay.level : true))
    .toSorted((a, b) => {
      const order =
        sort === "gap"
          ? a.gap - b.gap
          : sort === "number"
            ? a.number.localeCompare(b.number)
            : a.dueDate.getTime() - b.dueDate.getTime();
      return order * sign || a.number.localeCompare(b.number);
    });
}

/** 予定との差は保存していないため、条件に合うものをすべて計算してから、ページに分ける */
export async function listProgress(params: ProgressListParams, today: string, calendar: WorkCalendar) {
  const rows = await listProgressRows(params, today, calendar);
  return { total: rows.length, rows: rows.slice((params.page - 1) * params.size, params.page * params.size) };
}

export const listProgressForExport = listProgressRows;

const boardInclude = {
  item: { select: { name: true, unit: true } },
  inspections: {
    where: { type: "FINAL", status: { not: "CANCELLED" } },
    select: { id: true, status: true, requestedById: true },
  },
} satisfies Prisma.ProductionOrderInclude;

/** 最近完成したものとして、カンバンに残す日数 */
export const RECENT_DAYS = 7;

/** カンバンに並べる製造指示。完成したものは、直近の 7 日だけを加える */
export async function getKanban(today: string, calendar: WorkCalendar, department: string) {
  const open = await listOpenProductionOrders(department);
  const inspections = await db.inspection.findMany({
    where: { type: "FINAL", status: { not: "CANCELLED" }, productionOrderId: { in: open.map((row) => row.id) } },
    select: { id: true, productionOrderId: true, status: true, requestedById: true },
  });
  const completed = await db.productionOrder.findMany({
    where: {
      status: "COMPLETED",
      completedAt: { gte: startOfBusinessDay(addCalendarDays(today, -RECENT_DAYS)) },
      ...(department !== "ALL" && { departmentId: department }),
    },
    include: boardInclude,
    orderBy: { completedAt: "desc" },
  });
  return {
    open: open.map((order) => ({
      ...withProgress(order, today, calendar),
      inspection: inspections.find((row) => row.productionOrderId === order.id) ?? null,
    })),
    completed,
  };
}

export type KanbanOrder = Awaited<ReturnType<typeof getKanban>>["open"][number];
export type CompletedOrder = Awaited<ReturnType<typeof getKanban>>["completed"][number];

/** 予定か実績が期間に重なる製造指示。完成したものも含め、予定と実績を比べられるようにする */
export async function listGantt(from: string, to: string, department: string) {
  const rows = await db.productionOrder.findMany({
    where: {
      status: { notIn: ["PLANNED", "CANCELLED"] },
      ...(department !== "ALL" && { departmentId: department }),
      OR: [
        { plannedStart: { lte: fromIsoDate(to) }, plannedEnd: { gte: fromIsoDate(from) } },
        {
          startedAt: { lt: endOfBusinessDay(to) },
          OR: [{ completedAt: null }, { completedAt: { gte: startOfBusinessDay(from) } }],
        },
      ],
    },
    include: {
      item: { select: { name: true, unit: true } },
      operations: {
        orderBy: { sequence: "asc" },
        include: {
          process: { select: { name: true } },
          purchaseOrderLines: {
            where: { purchaseOrder: { status: { in: ["ORDERED", "COMPLETED"] } } },
            select: { purchaseOrder: { select: { orderDate: true } } },
          },
        },
      },
    },
    orderBy: [{ plannedStart: "asc" }, { number: "asc" }],
  });
  const orders = rows.map((order) => ({
    ...order,
    operations: order.operations.map((row) => {
      // 外注の工程は、発注した日から始まったものとする
      const ordered = row.purchaseOrderLines.map((line) => toIsoDate(line.purchaseOrder.orderDate)).toSorted()[0];
      const start = row.isOutsourced ? ordered : row.startedAt ? businessToday(row.startedAt) : undefined;
      return {
        id: row.id,
        name: row.process.name,
        isOutsourced: row.isOutsourced,
        plannedStart: toIsoDate(row.plannedStart),
        plannedEnd: toIsoDate(row.plannedEnd),
        actualStart: start ?? null,
        /** まだ終わっていなければ null */
        actualEnd: row.status === "COMPLETED" && row.completedAt ? businessToday(row.completedAt) : null,
      };
    }),
  }));
  // 検査だけが期間に残っているものは、描く帯がないため除く
  const overlaps = (start: string, end: string) => start <= to && end >= from;
  return orders.filter((order) =>
    order.operations.some(
      (row) =>
        overlaps(row.plannedStart, row.plannedEnd) ||
        (row.actualStart !== null && overlaps(row.actualStart, row.actualEnd ?? businessToday())),
    ),
  );
}

export type GanttOrder = Awaited<ReturnType<typeof listGantt>>[number];
