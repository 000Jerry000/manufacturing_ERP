import "server-only";
import { standardBreak, timeOn, toMinute } from "@/features/attendance/calc";
import { recordColumns } from "@/features/attendance/columns";
import { findOpenRecord, getMonthlyAttendance } from "@/features/attendance/queries";
import { ATTENDANCE_MONTH_STATUS, type AttendanceInput, hasTimes } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import type { Prisma } from "@/generated/prisma/client";
import type { AttendanceMonthStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDate, formatMinutes, formatTime, fromIsoDate, toIsoDate } from "@/lib/format";
import { monthLabel } from "@/lib/work-calendar";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 勤怠。日ごとの記録を変えるときは、必ずその月の行を先にロックし、入力中であることを確認する。
 * 打刻の時刻は記録そのものに残るため、監査ログには入力と修正だけを残す。
 */

type Tx = Prisma.TransactionClient;
type Target = { id: string; version: number };

const ownEmployeeId = async (tx: Tx, context: ServiceContext) =>
  context.actor
    ? ((await tx.user.findUnique({ where: { id: context.actor.id }, select: { employeeId: true } }))?.employeeId ?? null)
    : null;

/** 変更できるのは、本人と、勤怠を管理する人だけ */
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
      throw new BusinessError("今日は休みとして登録しています。出勤した場合は、勤怠の内容を直してください。");
    }
    await tx.attendanceRecord.upsert({
      where: { employeeId_workDate: key },
      create: { ...key, clockInAt: now, createdAt: context.now },
      update: { clockInAt: now },
    });
    return { message: `出勤を記録しました(${formatTime(now)})` };
  });
}

export async function clockOut(context: ServiceContext) {
  return db.$transaction(async (tx) => {
    const employee = await loadOwnEmployee(tx, context);
    const now = toMinute(nowOf(context));
    const found = await findOpenRecord(tx, employee.id, now);
    if (found) await lockOpenMonth(tx, employee.id, toIsoDate(found.workDate));
    // ロックを待つ間に、ほかの画面で退勤を記録した場合もある
    const record = found && (await findOpenRecord(tx, employee.id, now));
    if (!record?.clockInAt) {
      throw new BusinessError("出勤の記録が見つかりません。勤怠の画面で、出勤と退勤の時刻を入力してください。");
    }
    const { breakMinutes } = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    await tx.attendanceRecord.update({
      where: { id: record.id },
      data: { clockOutAt: now, breakMinutes: standardBreak(record.clockInAt, now, breakMinutes) },
    });
    return { message: `退勤を記録しました(${formatTime(now)})。お疲れさまでした。` };
  });
}

export function assertEmployed(employee: { hireDate: Date; retirementDate: Date | null }, isoDate: string) {
  const date = fromIsoDate(isoDate);
  if (date < employee.hireDate || (employee.retirementDate && date > employee.retirementDate)) {
    throw new BusinessError("在籍していない日の勤怠は登録できません。");
  }
}

/** 入力した時刻を、その日の出勤と退勤にする。退勤が出勤以前の時刻なら、翌日とみなす */
function resolveTimes(input: AttendanceInput, now: Date) {
  const today = businessToday(now);
  const { workDate, startTime, endTime } = input;
  const fail = (field: string, message: string): never => {
    throw new BusinessError(message, { [field]: message });
  };
  if (!hasTimes(input.type)) return { clockInAt: null, clockOutAt: null };
  if (workDate > today && (startTime || endTime || input.type === "WORK")) {
    fail(input.type === "WORK" ? "type" : "startTime", "先の日付には、休暇だけを登録できます。時刻は入力できません。");
  }
  // 半日の休暇は前もって登録し、当日に打刻できる。過ぎた日は、勤務した時刻まで必要
  const isAdvance = input.type === "HALF_LEAVE" && workDate >= today;
  if (!startTime) {
    if (endTime || !isAdvance) fail("startTime", "出勤の時刻を入力してください。");
    return { clockInAt: null, clockOutAt: null };
  }
  const clockInAt = timeOn(workDate, startTime);
  if (clockInAt > now) fail("startTime", "現在より前の時刻を入力してください。");
  if (!endTime) {
    if (workDate < today) fail("endTime", "退勤の時刻を入力してください。");
    return { clockInAt, clockOutAt: null };
  }
  const clockOutAt = timeOn(workDate, endTime, endTime <= startTime);
  if (clockOutAt > now) fail("endTime", "現在より前の時刻を入力してください。");
  if (input.breakMinutes * 60_000 >= clockOutAt.getTime() - clockInAt.getTime()) {
    fail("breakMinutes", "勤務した時間より短くしてください。");
  }
  return { clockInAt, clockOutAt };
}

export async function saveAttendance(context: ServiceContext, input: AttendanceInput) {
  await db.$transaction(async (tx) => {
    await assertCanChange(tx, context, input.employeeId);
    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw new BusinessError("対象の社員が見つかりません。");
    assertEmployed(employee, input.workDate);
    const times = resolveTimes(input, nowOf(context));
    if (input.type !== "WORK" && !(await loadCalendar(tx)).isWorking(input.workDate)) {
      const message = "休業日には、休暇や欠勤を登録できません。";
      throw new BusinessError(message, { type: message });
    }
    await lockOpenMonth(tx, employee.id, input.workDate);

    const key = { employeeId: employee.id, workDate: fromIsoDate(input.workDate) };
    const before = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: key } });
    if (before?.type !== input.type) assertNoLeaveRequest(before);
    const data = {
      type: input.type,
      ...times,
      breakMinutes: times.clockOutAt ? input.breakMinutes : 0,
      notes: input.notes,
    };
    const after = { ...key, ...data };
    const changes = diffDescriptions(before ? describe(recordColumns, before) : {}, describe(recordColumns, after));
    if (before && Object.keys(changes).length === 0) return;
    // 時刻を変えていなければ、打刻した記録のままにする
    const isManual =
      !before ||
      before.isManual ||
      before.clockInAt?.getTime() !== times.clockInAt?.getTime() ||
      before.clockOutAt?.getTime() !== times.clockOutAt?.getTime();
    await tx.attendanceRecord.upsert({
      where: { employeeId_workDate: key },
      create: { ...after, isManual, createdAt: context.now },
      update: { ...data, isManual },
    });
    await auditDay(tx, context, { employee, workDate: key.workDate, changes, verb: before ? "直しました" : "入力しました" });
  });
}

/** 休暇の申請と食い違わないよう、申請から登録した日は、申請を取り消して直す */
function assertNoLeaveRequest(record: { leaveRequestId: string | null } | null) {
  if (record?.leaveRequestId) {
    throw new BusinessError("休暇の申請から登録した日のため、変更できません。先に休暇の申請を取り消してください。");
  }
}

/** 誤って打刻した日などの記録を消す */
export async function removeAttendance(context: ServiceContext, input: { employeeId: string; workDate: string }) {
  await db.$transaction(async (tx) => {
    await assertCanChange(tx, context, input.employeeId);
    await lockOpenMonth(tx, input.employeeId, input.workDate);
    const before = await tx.attendanceRecord.findUnique({
      where: { employeeId_workDate: { employeeId: input.employeeId, workDate: fromIsoDate(input.workDate) } },
      include: { employee: true },
    });
    if (!before) return;
    assertNoLeaveRequest(before);
    await tx.attendanceRecord.delete({ where: { id: before.id } });
    const empty = Object.fromEntries(recordColumns.map(([label]) => [label, ""]));
    await auditDay(tx, context, {
      employee: before.employee,
      workDate: before.workDate,
      changes: diffDescriptions(describe(recordColumns, before), empty),
      verb: "消しました",
    });
  });
}

async function auditDay(
  tx: Tx,
  context: ServiceContext,
  { employee, workDate, changes, verb }: {
    employee: { id: string; name: string };
    workDate: Date;
    changes: ReturnType<typeof diffDescriptions>;
    verb: string;
  },
) {
  await writeAudit(tx, context, {
    action: "UPDATE",
    entityType: "attendance",
    entityId: employee.id,
    entityLabel: `${employee.name} ${formatDate(workDate)}`,
    summary: `${employee.name}さんの${formatDate(workDate)}の勤怠を${verb}`,
    changes,
  });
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
