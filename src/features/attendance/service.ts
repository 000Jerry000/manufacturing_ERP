import "server-only";
import { punchedBreakMinutes, standardBreak, toMinute } from "@/features/attendance/calc";
import { findOpenRecord, getMonthlyAttendance } from "@/features/attendance/queries";
import { ATTENDANCE_MONTH_STATUS, hasTimes } from "@/features/attendance/schema";
import { assertWorkFits } from "@/features/attendance/work-time";
import { getScheduler, isEmployedOn } from "@/features/schedules/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { AttendanceMonthStatus } from "@/generated/prisma/enums";
import { businessToday, formatDate, formatMinutes, formatTime, fromIsoDate, toIsoDate } from "@/lib/format";
import { monthLabel } from "@/lib/work-calendar";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 勤怠の打刻と、月ごとの承認。日ごとの記録を変えるときは、必ずその月の行を先にロックし、入力中であることを確認する。
 * 打刻の時刻は記録そのものに残るため、監査ログには修正だけを残す(correction-service.ts)。
 */

type Tx = Prisma.TransactionClient;
type Target = { id: string; version: number };

export const ownEmployeeId = async (tx: Tx, context: ServiceContext) =>
  context.actor
    ? ((await tx.user.findUnique({ where: { id: context.actor.id }, select: { employeeId: true } }))?.employeeId ?? null)
    : null;

/** 申請できるのは、本人と、勤怠を管理する人だけ */
export async function assertCanChange(tx: Tx, context: ServiceContext, employeeId: string) {
  if (!context.actor || context.actor.permissions.has("attendance.edit")) return;
  if ((await ownEmployeeId(tx, context)) !== employeeId) {
    throw new BusinessError("ほかの社員の勤怠は変更できません。");
  }
}

async function loadOwnEmployee(tx: Tx, context: ServiceContext) {
  const id = await ownEmployeeId(tx, context);
  if (!id) {
    throw new BusinessError(
      "ログイン中の利用者に社員がひも付いていないため、打刻できません。システム管理者に設定を依頼してください。",
    );
  }
  return tx.employee.findUniqueOrThrow({ where: { id } });
}

/** その日を含む月をロックする。初めて記録する月なら、ここで作る */
export async function lockOpenMonth(tx: Tx, employeeId: string, isoDate: string) {
  const month = fromIsoDate(`${isoDate.slice(0, 7)}-01`);
  await tx.attendanceMonth.createMany({ data: [{ employeeId, month }], skipDuplicates: true });
  const where = { employeeId_month: { employeeId, month } };
  const { id } = await tx.attendanceMonth.findUniqueOrThrow({ where });
  await lockRow(tx, "attendance_months", id);
  const sheet = await tx.attendanceMonth.findUniqueOrThrow({ where });
  if (sheet.status !== "OPEN") {
    throw new BusinessError(
      `${monthLabel(isoDate.slice(0, 7))}の勤怠は${ATTENDANCE_MONTH_STATUS[sheet.status].label}のため、変更できません。`,
    );
  }
  // 申請する画面を開いたあとの変更に気付けるようにする
  await tx.attendanceMonth.update({ where: { id }, data: { version: { increment: 1 } } });
}

export async function clockIn(context: ServiceContext) {
  return db.$transaction(async (tx) => {
    const employee = await loadOwnEmployee(tx, context);
    const now = toMinute(nowOf(context));
    const today = businessToday(now);
    assertEmployed(employee, today);
    await lockOpenMonth(tx, employee.id, today);
    const key = { employeeId: employee.id, workDate: fromIsoDate(today) };
    const open = await findOpenRecord(tx, employee.id, now);
    if (open) {
      throw new BusinessError(`${formatDate(open.workDate)}の退勤を記録していません。先に退勤を記録してください。`);
    }
    const existing = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: key } });
    if (existing?.clockInAt) throw new BusinessError("今日の出勤は、既に記録しています。");
    if (existing && !hasTimes(existing.type)) {
      throw new BusinessError("今日は休みとして登録しています。出勤した場合は、休暇を取り消すか、勤怠の修正を申請してください。");
    }
    await tx.attendanceRecord.upsert({
      where: { employeeId_workDate: key },
      create: { ...key, clockInAt: now, createdAt: context.now },
      update: { clockInAt: now },
    });
    return { message: `出勤を記録しました(${formatTime(now)})` };
  });
}

/** いま出勤している記録。ロックを待つ間に、ほかの画面で打刻した場合もあるため、ロックしてから読み直す */
async function lockOpenRecord(tx: Tx, context: ServiceContext, now: Date) {
  const employee = await loadOwnEmployee(tx, context);
  const found = await findOpenRecord(tx, employee.id, now);
  if (found) await lockOpenMonth(tx, employee.id, toIsoDate(found.workDate));
  const record = found && (await findOpenRecord(tx, employee.id, now));
  if (!record?.clockInAt) {
    throw new BusinessError("出勤の記録が見つかりません。勤怠の画面で、勤怠の修正を申請してください。");
  }
  return { ...record, clockInAt: record.clockInAt, openBreak: record.breaks.find((row) => !row.endedAt) ?? null };
}

export async function startBreak(context: ServiceContext) {
  return db.$transaction(async (tx) => {
    const now = toMinute(nowOf(context));
    const record = await lockOpenRecord(tx, context, now);
    if (record.openBreak) throw new BusinessError("既に休憩中です。");
    await tx.attendanceBreak.create({ data: { attendanceRecordId: record.id, startedAt: now, createdAt: context.now } });
    return { message: `休憩の開始を記録しました(${formatTime(now)})` };
  });
}

export async function endBreak(context: ServiceContext) {
  return db.$transaction(async (tx) => {
    const now = toMinute(nowOf(context));
    const { openBreak } = await lockOpenRecord(tx, context, now);
    if (!openBreak) throw new BusinessError("休憩の開始を記録していません。");
    await tx.attendanceBreak.update({ where: { id: openBreak.id }, data: { endedAt: now } });
    return { message: `休憩の終了を記録しました(${formatTime(now)})` };
  });
}

export async function clockOut(context: ServiceContext) {
  return db.$transaction(async (tx) => {
    const now = toMinute(nowOf(context));
    const record = await lockOpenRecord(tx, context, now);
    if (record.openBreak) throw new BusinessError("休憩中です。先に休憩の終了を記録してください。");
    const date = toIsoDate(record.workDate);
    const setting = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const { hours } = (await getScheduler(tx, record.employeeId, date))(date);
    // 休憩を打刻しなかった日は、長く働いた場合だけ、所定の休憩を取ったものとする
    const breakMinutes =
      record.breaks.length > 0
        ? punchedBreakMinutes(record.breaks)
        : standardBreak(record.clockInAt, now, { ...setting, ...(hours && { breakMinutes: hours.breakMinutes }) });
    // 作業中のまま帰ると、工数が勤怠の外にはみ出すため、先に作業の終了を記録してもらう。
    // 出勤の打刻は、もう変えられない。出勤より前の作業は、退勤を止めずに照合の画面で知らせ、修正の申請で直す
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: record.employeeId } });
    await assertWorkFits(tx, employee, date, { type: record.type, clockInAt: null, clockOutAt: now });
    await tx.attendanceRecord.update({ where: { id: record.id }, data: { clockOutAt: now, breakMinutes } });
    return { message: `退勤を記録しました(${formatTime(now)})。お疲れさまでした。` };
  });
}

export function assertEmployed(employee: { hireDate: Date; retirementDate: Date | null }, isoDate: string) {
  if (!isEmployedOn(employee, isoDate)) throw new BusinessError("在籍していない日の勤怠は登録できません。");
}

// ---- 月ごとの申請と承認 ------------------------------------

async function loadSheet(tx: Tx, target: Target) {
  await lockRow(tx, "attendance_months", target.id, target.version);
  const sheet = await tx.attendanceMonth.findUniqueOrThrow({
    where: { id: target.id },
    include: { employee: { select: { id: true, name: true, user: { select: { id: true } } } } },
  });
  const month = toIsoDate(sheet.month).slice(0, 7);
  return { ...sheet, month, label: `${sheet.employee.name} ${monthLabel(month)}` };
}

type Sheet = Awaited<ReturnType<typeof loadSheet>>;

async function transition(
  tx: Tx,
  context: ServiceContext,
  sheet: Sheet,
  options: {
    from: AttendanceMonthStatus;
    to: AttendanceMonthStatus;
    invalid: string;
    verb: string;
    data?: Prisma.AttendanceMonthUncheckedUpdateInput;
    details?: Record<string, string>;
  },
) {
  assertStatus(sheet.status, [options.from], options.invalid);
  await tx.attendanceMonth.update({
    where: { id: sheet.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "attendance",
    entityId: sheet.employee.id,
    label: sheet.label,
    summary: `${sheet.employee.name}さんの${monthLabel(sheet.month)}の勤怠${options.verb}`,
    before: ATTENDANCE_MONTH_STATUS[sheet.status].label,
    after: ATTENDANCE_MONTH_STATUS[options.to].label,
    details: options.details,
  });
}

/** 本人の画面と管理する人の画面で、開く場所が違う */
const ownHref = (sheet: Sheet) => `/my-attendance?month=${sheet.month}`;
const managerHref = (sheet: Sheet) => `/attendance/${sheet.employee.id}?month=${sheet.month}`;

/** 申請した人と、代わりに申請してもらった本人に知らせる */
async function notifyResult(tx: Tx, context: ServiceContext, sheet: Sheet, title: string, body = sheet.label) {
  const own = sheet.employee.user?.id ?? null;
  const text = body.slice(0, 500);
  await notifyRequester(tx, context, own, { title, body: text, href: ownHref(sheet) });
  if (sheet.requestedById !== own) {
    await notifyRequester(tx, context, sheet.requestedById, { title, body: text, href: managerHref(sheet) });
  }
}

export async function requestAttendanceApproval(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const sheet = await loadSheet(tx, target);
    await assertCanChange(tx, context, sheet.employee.id);
    assertStatus(sheet.status, ["OPEN"], "入力中の勤怠だけ申請できます。");
    const attendance = (await getMonthlyAttendance(sheet.employee.id, sheet.month, tx))!;
    const missing = attendance.missingDates;
    if (missing.length > 0) {
      const dates = missing.slice(0, 5).map((date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`);
      throw new BusinessError(
        `入力が終わっていない日があります: ${dates.join("、")}${missing.length > 5 ? ` ほか${missing.length - 5}日` : ""}`,
      );
    }
    if (attendance.pendingCorrections > 0) {
      throw new BusinessError("承認を待っている修正があります。承認されてから、申請してください。");
    }
    if (attendance.days.every((day) => !day.record)) throw new BusinessError("勤怠の記録がありません。");
    await transition(tx, context, sheet, {
      from: "OPEN",
      to: "PENDING",
      invalid: "入力中の勤怠だけ申請できます。",
      verb: "の承認を申請しました",
      data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    });
    await notifyApprovers(tx, context, "attendance.approve", {
      title: "勤怠の承認依頼が届いています",
      body: sheet.label,
      href: managerHref(sheet),
    });
  });
}

export async function withdrawAttendance(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const sheet = await loadSheet(tx, target);
    await assertCanChange(tx, context, sheet.employee.id);
    await transition(tx, context, sheet, {
      from: "PENDING",
      to: "OPEN",
      invalid: "承認待ちの勤怠だけ取り下げられます。",
      verb: "の申請を取り下げました",
      data: { requestedById: null },
    });
  });
}

/** 申請を代わりに行った場合も含めて、自分の勤怠は承認できない */
async function assertOthers(tx: Tx, context: ServiceContext, sheet: Sheet) {
  assertNotSelfApproval(context, sheet.requestedById);
  assertNotSelfApproval(context, sheet.employee.user?.id ?? null);
}

export async function approveAttendance(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const sheet = await loadSheet(tx, target);
    assertStatus(sheet.status, ["PENDING"], "承認待ちの勤怠だけ承認できます。");
    await assertOthers(tx, context, sheet);
    const { totals } = (await getMonthlyAttendance(sheet.employee.id, sheet.month, tx))!;
    await transition(tx, context, sheet, {
      from: "PENDING",
      to: "APPROVED",
      invalid: "承認待ちの勤怠だけ承認できます。",
      verb: "を承認しました",
      data: { ...totals, approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
      details: {
        出勤日数: `${totals.workDays}日`,
        勤務時間: formatMinutes(totals.workedMinutes),
        残業時間: formatMinutes(totals.overtimeMinutes),
      },
    });
    await notifyResult(tx, context, sheet, "勤怠が承認されました");
  });
}

/** 申請を差し戻す。承認したあとで誤りが見つかった場合も、理由を残して入力中に戻せる */
export async function returnAttendance(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const sheet = await loadSheet(tx, target);
    const wasApproved = sheet.status === "APPROVED";
    if (wasApproved) await assertOthers(tx, context, sheet);
    await transition(tx, context, sheet, {
      from: wasApproved ? "APPROVED" : "PENDING",
      to: "OPEN",
      invalid: "承認待ちか承認済の勤怠だけ、入力中に戻せます。",
      verb: wasApproved ? "の承認を取り消しました" : "を差し戻しました",
      data: { rejectionReason: reason, approvedById: null, approvedAt: null },
      details: { 理由: reason },
    });
    await notifyResult(
      tx,
      context,
      sheet,
      wasApproved ? "勤怠の承認が取り消されました" : "勤怠が差し戻されました",
      `${sheet.label}: ${reason}`,
    );
  });
}
