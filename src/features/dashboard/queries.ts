import "server-only";
import { listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { getPositions } from "@/features/inventory/positions";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import { boardSchema, getProcessBoard } from "@/features/process-board/queries";
import { lateProductionOrders, listProcessLoads } from "@/features/production/queries";
import { OPEN_PRODUCTION_STATUSES } from "@/features/production/schema";
import { latePurchaseOrders } from "@/features/purchase-orders/queries";
import { backlogLines } from "@/features/reports/queries";
import { lateSalesOrders } from "@/features/sales-orders/queries";
import { listShippableLines } from "@/features/shipments/queries";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { addCalendarDays, addMonths, datesBetween, monthLabel, monthRange } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";

/**
 * ホームに表示する数字。
 * リンク先の一覧と件数・金額が一致するよう、一覧と同じ条件を使う。権限は呼び出し側で確認する。
 */

type Approval = { label: string; count: number; href: string };

/** 自分が承認できる申請。自分で申請したものは、システム管理者を除いて含めない */
export async function pendingApprovals(user: Pick<CurrentUser, "id" | "isAdmin" | "permissions">): Promise<Approval[]> {
  const where = {
    status: "PENDING" as const,
    ...(!user.isAdmin && { OR: [{ requestedById: null }, { requestedById: { not: user.id } }] }),
  };
  const targets: { permission: Permission; label: string; href: string; count: () => Promise<number> }[] = [
    {
      permission: "quotations.approve",
      label: "見積",
      href: "/quotations?status=PENDING",
      count: () => db.quotation.count({ where }),
    },
    {
      permission: "salesOrders.approve",
      label: "受注",
      href: "/sales-orders?status=PENDING",
      count: () => db.salesOrder.count({ where }),
    },
    {
      permission: "purchaseOrders.approve",
      label: "発注",
      href: "/purchase-orders?status=PENDING",
      count: () => db.purchaseOrder.count({ where }),
    },
    {
      permission: "inspections.approve",
      label: "品質検査",
      href: "/inspections?status=PENDING",
      count: () => db.inspection.count({ where }),
    },
    {
      permission: "stocktakes.approve",
      label: "棚卸",
      href: "/stocktakes?status=PENDING",
      count: () => db.stocktake.count({ where }),
    },
  ];
  const approvals = await Promise.all(
    targets
      .filter((target) => user.permissions.has(target.permission))
      .map(async ({ label, href, count }) => ({ label, href, count: await count() })),
  );
  // 勤怠は月ごとの画面で承認するため、月ごとに分ける
  const months = user.permissions.has("attendance.approve")
    ? await db.attendanceMonth.groupBy({
        by: ["month"],
        where: {
          ...where,
          ...(!user.isAdmin && { NOT: { employee: { user: { id: user.id } } } }),
        },
        _count: true,
        orderBy: { month: "asc" },
      })
    : [];
  return [
    ...approvals,
    ...months.map((row) => {
      const month = toIsoDate(row.month).slice(0, 7);
      return { label: `${monthLabel(month)}の勤怠`, count: row._count, href: `/attendance?month=${month}&status=PENDING` };
    }),
  ].filter((row) => row.count > 0);
}

/** 今月と先月の売上高(税抜) */
export async function monthlySales(today = businessToday()) {
  const amountOf = async (month: string) => {
    const { from, to } = monthRange(month);
    const result = await db.sale.aggregate({
      where: { salesDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
      _sum: { amount: true },
    });
    return toDecimal(result._sum.amount ?? 0);
  };
  const month = today.slice(0, 7);
  const [current, previous] = await Promise.all([amountOf(month), amountOf(addMonths(month, -1))]);
  return { current, previous, ...monthRange(month) };
}

export async function orderSummary(today = businessToday()) {
  const [open, late, lines] = await Promise.all([
    db.salesOrder.count({ where: { status: "CONFIRMED" } }),
    db.salesOrder.count({ where: lateSalesOrders(today) }),
    backlogLines(),
  ]);
  return { open, late, backlog: sum(lines.map((line) => line.amount)) };
}

export async function productionSummary(today = businessToday()) {
  const [open, late] = await Promise.all([
    db.productionOrder.count({ where: { status: { in: [...OPEN_PRODUCTION_STATUSES] } } }),
    db.productionOrder.count({ where: lateProductionOrders(today) }),
  ]);
  return { open, late };
}

export const latePurchaseCount = (today = businessToday()) =>
  db.purchaseOrder.count({ where: latePurchaseOrders(today) });

export const shortItemCount = async () => (await getPositions(db)).filter((row) => row.shortage.gt(0)).length;

export async function overdueReceivables(today = businessToday()) {
  const rows = await db.invoice.findMany({
    where: { ...OPEN_INVOICE, dueDate: { lt: fromIsoDate(today) } },
    select: { totalAmount: true, paidAmount: true },
  });
  return { count: rows.length, amount: sum(rows.map((row) => row.totalAmount.sub(row.paidAmount))) };
}

/** 表に出す件数。続きは、それぞれの画面で確認する */
const LIST_LIMIT = 8;

/** 着手できる工程と、予定より遅れている工程 */
export async function processSummary() {
  const { rows } = await getProcessBoard(boardSchema.parse({}));
  const ready = rows.filter((row) => row.state === "READY");
  return { ready: ready.length, late: rows.filter((row) => row.isLate).length, next: ready.slice(0, LIST_LIMIT) };
}

/** 納期の近い(過ぎたものを含む)未出荷の明細と、在庫がそろって出荷できる数 */
export async function shippingSummary() {
  const lines = await listShippableLines();
  return { total: lines.length, ready: lines.filter((line) => line.isReady).length, next: lines.slice(0, LIST_LIMIT) };
}

/** 今日、出勤した人数と休みの人数 */
export async function todayAttendance(today = businessToday()) {
  const rows = await listMonthlyAttendance(attendanceListSchema.parse({ month: today.slice(0, 7) }));
  const days = rows.flatMap((row) => row.days.filter((day) => day.date === today && day.isEmployed));
  return {
    employees: days.length,
    present: days.filter((day) => day.record?.clockInAt).length,
    absent: days.filter((day) => day.record && !day.record.clockInAt).length,
  };
}

const LOAD_DAYS = 14;

/** 今日から 2 週間の、工程ごとの負荷(予定時間 ÷ 稼働日の能力) */
export async function upcomingLoads(today = businessToday()) {
  const to = addCalendarDays(today, LOAD_DAYS - 1);
  const calendar = await loadCalendar(db);
  const workingDays = datesBetween(today, to).filter((date) => calendar.isWorking(date)).length;
  const loads = await listProcessLoads(today, to, calendar);
  return loads.map((load) => {
    const minutes = [...load.minutes.values()].reduce((total, value) => total + value, 0);
    const capacity = load.dailyCapacityMinutes * workingDays;
    return { id: load.id, name: load.name, minutes, rate: capacity > 0 ? Math.round((minutes / capacity) * 100) : 0 };
  });
}
