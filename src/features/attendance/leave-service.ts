import "server-only";
import { getLeaveAccount } from "@/features/attendance/leave-queries";
import { LEAVE_REQUEST_STATUS, LEAVE_TYPE_LABELS, type LeaveRequestInput } from "@/features/attendance/schema";
import { assertCanChange, assertEmployed, lockOpenMonth } from "@/features/attendance/service";
import { assertWorkFits } from "@/features/attendance/work-time";
import { getScheduler } from "@/features/schedules/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { LeaveRequestStatus, LeaveType } from "@/generated/prisma/enums";
import { formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { datesBetween } from "@/lib/work-calendar";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 休暇の申請。承認すると、期間中の勤務する日に勤怠の記録を登録する。
 * ロックは、社員 → 申請 → 勤怠の月の順に取る。
 */

type Tx = Prisma.TransactionClient;
type Target = { id: string; version: number };
type Period = { employeeId: string; type: LeaveType; startDate: string; endDate: string };

/** 休暇になる、勤務する日。既に勤怠を記録した日があれば、申請も承認もできない */
async function resolveDays(tx: Tx, { employeeId, type, startDate, endDate }: Period) {
  const scheduleOn = await getScheduler(tx, employeeId, startDate, endDate);
  const dates = datesBetween(startDate, endDate).filter((date) => scheduleOn(date).isWorking);
  if (dates.length === 0) {
    const message = "期間の中に、勤務する日がありません。";
    throw new BusinessError(message, { startDate: message });
  }
  const records = await tx.attendanceRecord.findMany({
    where: { employeeId, workDate: { in: dates.map(fromIsoDate) } },
    orderBy: { workDate: "asc" },
  });
  // 半日の休暇は、出勤した日にも付けられる
  const conflict = records.find((record) => type !== "HALF_LEAVE" || record.type !== "WORK");
  if (conflict) {
    const message = `${formatDate(conflict.workDate)}は、既に勤怠を記録しています。`;
    throw new BusinessError(message, { startDate: message });
  }
  return { dates, days: type === "HALF_LEAVE" ? "0.5" : String(dates.length) };
}

/** 有給休暇は、付与した日数の中で取る。承認を待っている分も、使うものとして数える */
async function assertBalance(tx: Tx, { employeeId, type }: Pick<Period, "employeeId" | "type">, dates: string[], exceptId?: string) {
  if (type === "SPECIAL_LEAVE") return;
  const days = type === "HALF_LEAVE" ? 0.5 : 1;
  const uses = dates.map((date) => ({ date, days }));
  const before = await getLeaveAccount(tx, employeeId, { exceptId });
  const after = await getLeaveAccount(tx, employeeId, { exceptId, uses });
  if (after.balance.shortage <= before.balance.shortage) return;
  const message = `有給休暇の残りが足りません(残り${before.balance.remaining}日)。`;
  throw new BusinessError(message, { startDate: message });
}

const labelOf = (row: { employee: { name: string }; type: LeaveType; startDate: Date; endDate: Date }) => {
  const [from, to] = [formatDate(row.startDate), formatDate(row.endDate)];
  return `${row.employee.name} ${LEAVE_TYPE_LABELS[row.type]} ${from === to ? from : `${from}〜${to}`}`;
};

const employeeHref = (row: { employeeId: string; startDate: Date }) =>
  `/attendance/${row.employeeId}?month=${toIsoDate(row.startDate).slice(0, 7)}`;

export async function requestLeave(context: ServiceContext, input: LeaveRequestInput) {
  return db.$transaction(async (tx) => {
    await assertCanChange(tx, context, input.employeeId);
    // 重なる申請が同時に登録されないよう、社員ごとに 1 件ずつ処理する
    await lockRow(tx, "employees", input.employeeId);
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: input.employeeId } });
    assertEmployed(employee, input.startDate);
    assertEmployed(employee, input.endDate);
    const overlap = await tx.leaveRequest.findFirst({
      where: {
        employeeId: employee.id,
        status: { in: ["PENDING", "APPROVED"] },
        startDate: { lte: fromIsoDate(input.endDate) },
        endDate: { gte: fromIsoDate(input.startDate) },
      },
      include: { employee: true },
    });
    if (overlap) {
      const message = `期間が重なる申請「${labelOf(overlap)}」があります。`;
      throw new BusinessError(message, { startDate: message });
    }
    const { dates, days } = await resolveDays(tx, input);
    await assertBalance(tx, input, dates);
    const row = await tx.leaveRequest.create({
      data: {
        employeeId: employee.id,
        type: input.type,
        startDate: fromIsoDate(input.startDate),
        endDate: fromIsoDate(input.endDate),
        days,
        reason: input.reason,
        requestedById: context.actor?.id ?? null,
        createdAt: context.now,
      },
      include: { employee: true },
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "leaveRequest",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `休暇「${labelOf(row)}」を申請しました`,
      changes: {
        日数: { before: "", after: `${row.days}日` },
        ...(row.reason && { 理由: { before: "", after: row.reason } }),
      },
    });
    await notifyApprovers(tx, context, "attendance.approve", {
      title: "休暇の承認依頼が届いています",
      body: labelOf(row),
      href: "/leaves?status=PENDING",
    });
    return { id: row.id };
  });
}

async function findForUpdate(tx: Tx, { id, version }: Target) {
  const found = await tx.leaveRequest.findUnique({ where: { id }, select: { employeeId: true } });
  if (found) await lockRow(tx, "employees", found.employeeId);
  await lockRow(tx, "leave_requests", id, version);
  return tx.leaveRequest.findUniqueOrThrow({
    where: { id },
    include: { employee: { select: { name: true, hireDate: true, retirementDate: true, user: { select: { id: true } } } } },
  });
}

type LeaveRow = Awaited<ReturnType<typeof findForUpdate>>;

async function transition(
  tx: Tx,
  context: ServiceContext,
  row: LeaveRow,
  options: {
    to: LeaveRequestStatus;
    verb: string;
    data: Prisma.LeaveRequestUncheckedUpdateInput;
    details?: Record<string, string>;
  },
) {
  await tx.leaveRequest.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "leaveRequest",
    entityId: row.id,
    label: labelOf(row),
    summary: `休暇「${labelOf(row)}」を${options.verb}`,
    before: LEAVE_REQUEST_STATUS[row.status].label,
    after: LEAVE_REQUEST_STATUS[options.to].label,
    details: options.details,
  });
}

/** 申請した人と、代わりに申請してもらった本人に知らせる */
async function notifyResult(tx: Tx, context: ServiceContext, row: LeaveRow, title: string, reason = "") {
  const own = row.employee.user?.id ?? null;
  const body = [labelOf(row), reason].filter(Boolean).join(": ").slice(0, 500);
  const month = toIsoDate(row.startDate).slice(0, 7);
  await notifyRequester(tx, context, own, { title, body, href: `/my-attendance?month=${month}` });
  if (row.requestedById !== own) {
    await notifyRequester(tx, context, row.requestedById, { title, body, href: employeeHref(row) });
  }
}

/** 代わりに申請した場合も含めて、自分の休暇は承認できない */
function assertOthers(context: ServiceContext, row: LeaveRow) {
  assertNotSelfApproval(context, row.requestedById);
  assertNotSelfApproval(context, row.employee.user?.id ?? null);
}

/** 期間に含まれる月をロックし、勤怠が入力中であることを確認する */
async function lockMonths(tx: Tx, employeeId: string, dates: string[]) {
  const months = [...new Set(dates.map((date) => date.slice(0, 7)))].sort();
  for (const month of months) await lockOpenMonth(tx, employeeId, `${month}-01`);
}

export async function approveLeave(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの休暇だけ承認できます。");
    assertOthers(context, row);
    const period = { ...row, startDate: toIsoDate(row.startDate), endDate: toIsoDate(row.endDate) };
    // 申請したあとで退職日が決まった場合もある
    assertEmployed(row.employee, period.endDate);
    await lockMonths(tx, row.employeeId, datesBetween(period.startDate, period.endDate));
    // 申請したあとで、勤務予定や勤怠の記録、有給休暇の残りが変わっていることもある
    const { dates, days } = await resolveDays(tx, period);
    await assertBalance(tx, row, dates, row.id);
    for (const date of dates) {
      // 半日の休暇は、残りの半日の勤務と実績をそのまま残す
      if (row.type !== "HALF_LEAVE") {
        const employee = { id: row.employeeId, name: row.employee.name };
        await assertWorkFits(tx, employee, date, { type: row.type, clockInAt: null, clockOutAt: null });
      }
      const key = { employeeId: row.employeeId, workDate: fromIsoDate(date) };
      await tx.attendanceRecord.upsert({
        where: { employeeId_workDate: key },
        create: {
          ...key,
          type: row.type,
          isManual: true,
          notes: row.reason,
          leaveRequestId: row.id,
          createdAt: context.now,
        },
        update: { type: row.type, leaveRequestId: row.id },
      });
    }
    await transition(tx, context, row, {
      to: "APPROVED",
      verb: "承認しました",
      data: { days, approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
      details: { 日数: `${days}日` },
    });
    await notifyResult(tx, context, row, "休暇が承認されました");
  });
}

export async function rejectLeave(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの休暇だけ却下できます。");
    await transition(tx, context, row, {
      to: "REJECTED",
      verb: "却下しました",
      data: { rejectionReason: reason },
      details: { 却下の理由: reason },
    });
    await notifyResult(tx, context, row, "休暇が却下されました", reason);
  });
}

/** 休暇を取り消す。承認したあとなら、登録した勤怠も元に戻す */
export async function cancelLeave(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await assertCanChange(tx, context, row.employeeId);
    assertStatus(row.status, ["PENDING", "APPROVED"], "承認待ちか承認済の休暇だけ取り消せます。");
    if (row.status === "APPROVED") {
      const where = { leaveRequestId: row.id };
      const records = await tx.attendanceRecord.findMany({ where, select: { workDate: true } });
      await lockMonths(
        tx,
        row.employeeId,
        records.map((record) => toIsoDate(record.workDate)),
      );
      // 半日の休暇で出勤の時刻があれば、出勤した日として残す
      await tx.attendanceRecord.updateMany({
        where: { ...where, clockInAt: { not: null } },
        data: { type: "WORK", leaveRequestId: null },
      });
      await tx.attendanceRecord.deleteMany({ where });
    }
    await transition(tx, context, row, {
      to: "CANCELLED",
      verb: "取り消しました",
      data: { cancelledById: context.actor?.id ?? null, cancelledAt: nowOf(context), cancelReason: reason },
      details: { 取消理由: reason },
    });
    await notifyResult(tx, context, row, "休暇が取り消されました", reason);
  });
}
