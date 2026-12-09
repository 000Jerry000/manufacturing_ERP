import "server-only";
import { listLeaveAccounts, listLeaveRequests } from "@/features/attendance/leave-queries";
import { listMissingDays, listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema, leaveBalanceListSchema, leaveListSchema } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { listExpectedLines } from "@/features/goods-receipts/queries";
import { expectedReceiptListSchema } from "@/features/goods-receipts/schema";
import { getPositions } from "@/features/inventory/positions";
import { OPEN_INVOICE, listBillingTargets, listInvoices } from "@/features/invoices/queries";
import { invoiceListSchema } from "@/features/invoices/schema";
import { boardSchema, getProcessBoard } from "@/features/process-board/queries";
import { lateProductionOrders, listProcessLoads } from "@/features/production/queries";
import { OPEN_PRODUCTION_STATUSES } from "@/features/production/schema";
import { latePurchaseOrders } from "@/features/purchase-orders/queries";
import { countWaitingLines } from "@/features/purchase-requests/queries";
import { openQuotations } from "@/features/quotations/queries";
import { getSuggestions } from "@/features/replenishment/queries";
import { attendanceByMonth } from "@/features/reports/operations";
import { backlogLines } from "@/features/reports/queries";
import { lateSalesOrders } from "@/features/sales-orders/queries";
import { listShippableLines } from "@/features/shipments/queries";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { Decimal, sum, toDecimal } from "@/lib/money";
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
  // 代理で申請された場合も、自分の勤怠と休暇は承認できない
  const notOwn = user.isAdmin ? {} : { NOT: { employee: { user: { id: user.id } } } };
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
      permission: "purchaseRequests.approve",
      label: "購買依頼",
      href: "/purchase-requests?status=PENDING",
      count: () => db.purchaseRequest.count({ where }),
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
    {
      permission: "attendance.approve",
      label: "休暇",
      href: "/leaves?status=PENDING",
      count: () => db.leaveRequest.count({ where: { ...where, ...notOwn } }),
    },
    {
      permission: "attendance.approve",
      label: "勤怠の修正",
      href: "/attendance/corrections?status=PENDING",
      count: () => db.attendanceCorrection.count({ where: { ...where, ...notOwn } }),
    },
    {
      permission: "inspections.approve",
      label: "対策の効果の確認",
      href: "/defect-reports/actions?state=DONE",
      count: () =>
        db.correctiveAction.count({
          where: {
            status: "DONE",
            defectReport: { status: { in: ["OPEN", "IN_PROGRESS"] } },
            ...(!user.isAdmin && { OR: [{ completedById: null }, { completedById: { not: user.id } }] }),
          },
        }),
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
        where: { ...where, ...notOwn },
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

/** 今月と先月の、売上高(税抜)と売上原価 */
export async function monthlySales(today = businessToday()) {
  const totalsOf = async (month: string) => {
    const { from, to } = monthRange(month);
    const { _sum } = await db.sale.aggregate({
      where: { salesDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
      _sum: { amount: true, cost: true },
    });
    return { amount: toDecimal(_sum.amount ?? 0), cost: toDecimal(_sum.cost ?? 0) };
  };
  const month = today.slice(0, 7);
  const [current, previous] = await Promise.all([totalsOf(month), totalsOf(addMonths(month, -1))]);
  return { current, previous, ...monthRange(month) };
}

/** 承認を待っているか、得意先の返事を待っている見積 */
export async function quotationSummary() {
  const [open, pending] = await Promise.all([
    db.quotation.aggregate({ where: openQuotations(), _count: true, _sum: { subtotal: true } }),
    db.quotation.count({ where: { AND: [openQuotations(), { status: "PENDING" }] } }),
  ]);
  return { open: open._count, pending, amount: toDecimal(open._sum.subtotal ?? 0) };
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

/** 入金が残っている請求と、そのうち支払期日を過ぎたもの */
export async function receivableSummary(today = businessToday()) {
  const rows = await db.invoice.findMany({
    where: OPEN_INVOICE,
    select: { totalAmount: true, paidAmount: true, dueDate: true },
  });
  const totalOf = (invoices: typeof rows) => ({
    count: invoices.length,
    amount: sum(invoices.map((row) => row.totalAmount.sub(row.paidAmount))),
  });
  return { open: totalOf(rows), overdue: totalOf(rows.filter((row) => isOverdue(row.dueDate, today))) };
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

/** まだ届いていない品物と、そのうち今日までに届くはずのもの */
export async function expectedReceipts() {
  const [{ total, rows }, due] = await Promise.all([
    listExpectedLines(expectedReceiptListSchema.parse({})),
    listExpectedLines(expectedReceiptListSchema.parse({ due: "TODAY" })),
  ]);
  return { total, due: due.total, next: rows.slice(0, LIST_LIMIT) };
}

/** 承認されて発注を待っている依頼の明細と、手配が必要な材料 */
export async function purchasingSummary(today = businessToday()) {
  const [waiting, suggestions] = await Promise.all([countWaitingLines(), getSuggestions(db, { today })]);
  return { waiting, suggestions: suggestions.length, urgent: suggestions.filter((row) => row.urgency !== "LATER").length };
}

/** 締日を過ぎて、まだ請求を作っていない得意先 */
export async function billingSummary(today = businessToday()) {
  const targets = await listBillingTargets(today);
  return { count: targets.length, amount: sum(targets.map((row) => row.totalAmount)) };
}

/** 入金を待っている請求を、支払期限の早い順に返す */
export async function dueInvoices() {
  const { rows } = await listInvoices(invoiceListSchema.parse({ status: "OPEN", sort: "dueDate", dir: "asc" }));
  return rows.slice(0, LIST_LIMIT);
}

/** 打刻もれと、年 5 日の有給休暇をまだ取っていない人 */
export async function staffSummary() {
  const [missing, obligation] = await Promise.all([
    listMissingDays({ q: "", department: "ALL" }),
    listLeaveAccounts(leaveBalanceListSchema.parse({ state: "OBLIGATION" })),
  ]);
  return { missing: missing.length, obligation: obligation.length };
}

const OVERTIME_MONTHS = 6;

/** 1 人あたりの残業時間 */
export async function overtimeByMonth(today = businessToday()) {
  const month = today.slice(0, 7);
  const rows = await attendanceByMonth({ from: addMonths(month, 1 - OVERTIME_MONTHS), to: month });
  return rows.map((row) => ({
    month: row.month,
    hours: toDecimal(row.overtimeMinutes).div(60).div(Math.max(1, row.employees)).toDecimalPlaces(1, Decimal.ROUND_HALF_UP),
  }));
}

/** 承認待ちか承認済の、今日からの休暇 */
export async function upcomingLeaves(today = businessToday()) {
  const { rows } = await listLeaveRequests(leaveListSchema.parse({ from: today, dir: "asc" }));
  return rows.filter((row) => row.status === "PENDING" || row.status === "APPROVED").slice(0, LIST_LIMIT);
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
