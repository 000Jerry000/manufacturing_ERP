import "server-only";
import { punchedBreakMinutes } from "@/features/attendance/calc";
import { correctionAfter, correctionBefore, recordColumns } from "@/features/attendance/columns";
import { recordInclude } from "@/features/attendance/queries";
import { CORRECTION_STATUS, type CorrectionInput } from "@/features/attendance/schema";
import { assertEmployed, lockOpenMonth, ownEmployeeId } from "@/features/attendance/service";
import { assertWorkFits } from "@/features/attendance/work-time";
import { getScheduler } from "@/features/schedules/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { AttendanceCorrectionStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { timeOn } from "@/lib/work-calendar";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 勤怠の修正。本人は理由を付けて申請し、承認されると記録に反映する。
 * 勤怠を管理する人は、ほかの社員の記録を直接直せる。どちらの場合も、修正前後の内容と理由を残す。
 * ロックは、社員 → 修正 → 勤怠の月の順に取る。
 */

type Tx = Prisma.TransactionClient;
type Target = { id: string; version: number };

const correctionInclude = {
  employee: { include: { department: { select: { name: true } }, user: { select: { id: true } } } },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} satisfies Prisma.AttendanceCorrectionInclude;

type Correction = Prisma.AttendanceCorrectionGetPayload<{ include: typeof correctionInclude }>;

const fail = (field: string, message: string): never => {
  throw new BusinessError(message, { [field]: message });
};

/** 入力した時刻を、その日の出勤と退勤にする。退勤が出勤以前の時刻なら、翌日とみなす */
function resolveTimes(input: CorrectionInput, now: Date) {
  const today = businessToday(now);
  const { workDate, startTime, endTime } = input;
  if (workDate > today) fail("workDate", "今日までの日付を入力してください。休暇は、休暇の申請で登録します。");
  if (input.type !== "WORK" && input.type !== "HALF_LEAVE") return { clockInAt: null, clockOutAt: null };
  if (!startTime) return fail("startTime", "出勤の時刻を入力してください。");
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

const findRecord = (tx: Tx, employeeId: string, workDate: Date) =>
  tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId, workDate } }, include: recordInclude });

type DayRecord = Awaited<ReturnType<typeof findRecord>>;

/** 休暇の申請と食い違わないよう、申請から登録した日は、申請を取り消して直す */
function assertNoLeaveRequest(record: DayRecord, type: CorrectionInput["type"]) {
  if (record?.leaveRequestId && record.type !== type) {
    throw new BusinessError("休暇の申請から登録した日のため、変更できません。先に休暇の申請を取り消してください。");
  }
  if (type === "HALF_LEAVE" && record?.type !== "HALF_LEAVE") {
    fail("type", "休暇は、休暇の申請で登録してください。");
  }
}

/** 修正の内容を確かめて、修正前の内容と一緒に登録する */
async function createCorrection(
  tx: Tx,
  context: ServiceContext,
  input: CorrectionInput,
  status: Extract<AttendanceCorrectionStatus, "PENDING" | "APPROVED">,
) {
  await lockRow(tx, "employees", input.employeeId);
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: input.employeeId } });
  assertEmployed(employee, input.workDate);
  const times = resolveTimes(input, nowOf(context));
  const schedule = (await getScheduler(tx, employee.id, input.workDate))(input.workDate);
  if (input.type === "ABSENCE" && !schedule.isWorking) fail("type", "休みの日には、欠勤を登録できません。");
  await lockOpenMonth(tx, employee.id, input.workDate);

  const workDate = fromIsoDate(input.workDate);
  const before = await findRecord(tx, employee.id, workDate);
  assertNoLeaveRequest(before, input.type);
  const content = {
    type: input.type,
    ...times,
    breakMinutes: times.clockOutAt ? input.breakMinutes : 0,
    notes: input.notes,
  };
  await assertWorkFits(tx, employee, input.workDate, content.type && { ...content, type: content.type });
  if (!before && !content.type) throw new BusinessError("この日の記録はありません。");
  if (before && content.type) {
    const after = { ...content, type: content.type, workDate };
    const changes = diffDescriptions(describe(recordColumns, before), describe(recordColumns, after));
    if (Object.keys(changes).length === 0) throw new BusinessError("変更した項目がありません。");
  }
  const pending = await tx.attendanceCorrection.findFirst({ where: { employeeId: employee.id, workDate, status: "PENDING" } });
  if (pending) {
    throw new BusinessError("この日には、承認を待っている修正があります。先に承認・却下するか、取り下げてください。");
  }
  const now = nowOf(context);
  return tx.attendanceCorrection.create({
    data: {
      employeeId: employee.id,
      workDate,
      status,
      ...content,
      beforeType: before?.type ?? null,
      beforeClockInAt: before?.clockInAt ?? null,
      beforeClockOutAt: before?.clockOutAt ?? null,
      beforeBreakMinutes: before?.breakMinutes ?? 0,
      reason: input.reason,
      requestedById: context.actor?.id ?? null,
      ...(status === "APPROVED" && { decidedById: context.actor?.id ?? null, decidedAt: now }),
      createdAt: context.now,
    },
    include: correctionInclude,
  });
}

/** 修正の内容を、その日の記録に反映する */
async function applyCorrection(tx: Tx, context: ServiceContext, row: Correction) {
  const { employee, workDate, type, clockInAt, clockOutAt, breakMinutes, notes } = row;
  const before = await findRecord(tx, employee.id, workDate);
  const after = { type, clockInAt, clockOutAt, breakMinutes, notes };
  // 申請したあとで、作業の実績を登録していることもある
  await assertWorkFits(tx, employee, toIsoDate(workDate), type && { type, clockInAt, clockOutAt });
  if (type === null) {
    if (before) await tx.attendanceRecord.delete({ where: { id: before.id } });
  } else {
    const data = { ...after, type, isManual: true };
    const record = await tx.attendanceRecord.upsert({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
      create: { employeeId: employee.id, workDate, ...data, createdAt: context.now },
      update: data,
    });
    // 打刻した休憩と食い違う内容に直したら、休憩の打刻は残さない。打刻していた時刻は、監査ログで確認できる
    const rests = before?.breaks ?? [];
    const keepsBreaks =
      rests.every((rest) => rest.endedAt && clockInAt && clockOutAt && rest.startedAt >= clockInAt && rest.endedAt <= clockOutAt) &&
      punchedBreakMinutes(rests) === breakMinutes;
    if (!keepsBreaks) await tx.attendanceBreak.deleteMany({ where: { attendanceRecordId: record.id } });
  }
  const empty = Object.fromEntries(recordColumns.map(([label]) => [label, ""]));
  await writeAudit(tx, context, {
    action: "UPDATE",
    entityType: "attendance",
    entityId: employee.id,
    entityLabel: labelOf(row),
    summary: `${employee.name}さんの${formatDate(workDate)}の勤怠を修正しました`,
    changes: {
      ...diffDescriptions(
        before ? describe(recordColumns, before) : empty,
        type ? describe(recordColumns, { ...after, type, workDate }) : empty,
      ),
      修正の理由: { before: "", after: row.reason },
    },
  });
}

const labelOf = (row: { employee: { name: string }; workDate: Date }) => `${row.employee.name} ${formatDate(row.workDate)}`;
const ownHref = (row: Correction) => `/my-attendance?month=${toIsoDate(row.workDate).slice(0, 7)}`;

const rethrowPending = (error: unknown): never => {
  // 2 つの画面から同時に申請した場合
  if (isUniqueViolation(error)) throw new BusinessError("この日には、承認を待っている修正があります。");
  throw error;
};

/** 本人による修正の申請 */
export async function requestCorrection(context: ServiceContext, input: CorrectionInput) {
  return db
    .$transaction(async (tx) => {
      if ((await ownEmployeeId(tx, context)) !== input.employeeId) {
        throw new BusinessError("ほかの社員の勤怠は変更できません。");
      }
      const row = await createCorrection(tx, context, input, "PENDING");
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "attendanceCorrection",
        entityId: row.id,
        entityLabel: labelOf(row),
        summary: `${row.employee.name}さんの${formatDate(row.workDate)}の勤怠の修正を申請しました`,
        changes: {
          勤怠: { before: correctionBefore(row), after: correctionAfter(row) },
          修正の理由: { before: "", after: row.reason },
        },
      });
      await notifyApprovers(tx, context, "attendance.approve", {
        title: "勤怠の修正の承認依頼が届いています",
        body: `${labelOf(row)}: ${row.reason}`.slice(0, 500),
        href: "/attendance/corrections?status=PENDING",
      });
      return { id: row.id };
    })
    .catch(rethrowPending);
}

/** 勤怠を管理する人による修正。自分の記録は、ほかの人の承認を受ける */
export async function correctAttendance(context: ServiceContext, input: CorrectionInput) {
  return db
    .$transaction(async (tx) => {
      if (context.actor && !context.actor.permissions.has("attendance.edit")) {
        throw new BusinessError("ほかの社員の勤怠は変更できません。");
      }
      if (context.actor && !context.actor.isAdmin && (await ownEmployeeId(tx, context)) === input.employeeId) {
        throw new BusinessError("自分の勤怠は直接直せません。修正を申請し、ほかの承認者に依頼してください。");
      }
      const row = await createCorrection(tx, context, input, "APPROVED");
      await applyCorrection(tx, context, row);
      await notifyRequester(tx, context, row.employee.user?.id ?? null, {
        title: "勤怠が修正されました",
        body: `${labelOf(row)}: ${row.reason}`.slice(0, 500),
        href: ownHref(row),
      });
      return { id: row.id };
    })
    .catch(rethrowPending);
}

async function findForUpdate(tx: Tx, { id, version }: Target) {
  const found = await tx.attendanceCorrection.findUnique({ where: { id } });
  if (found) await lockRow(tx, "employees", found.employeeId);
  await lockRow(tx, "attendance_corrections", id, version);
  return tx.attendanceCorrection.findUniqueOrThrow({ where: { id }, include: correctionInclude });
}

async function decide(
  tx: Tx,
  context: ServiceContext,
  row: Correction,
  options: { to: AttendanceCorrectionStatus; verb: string; rejectionReason?: string },
) {
  await tx.attendanceCorrection.update({
    where: { id: row.id },
    data: {
      status: options.to,
      ...(options.to !== "CANCELLED" && { decidedById: context.actor?.id ?? null, decidedAt: nowOf(context) }),
      rejectionReason: options.rejectionReason ?? "",
      version: { increment: 1 },
    },
  });
  await auditStatusChange(tx, context, {
    entityType: "attendanceCorrection",
    entityId: row.id,
    label: labelOf(row),
    summary: `${row.employee.name}さんの${formatDate(row.workDate)}の勤怠の修正を${options.verb}`,
    before: CORRECTION_STATUS[row.status].label,
    after: CORRECTION_STATUS[options.to].label,
    details: options.rejectionReason ? { 却下の理由: options.rejectionReason } : undefined,
  });
}

export async function approveCorrection(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの修正だけ承認できます。");
    assertNotSelfApproval(context, row.requestedById);
    assertNotSelfApproval(context, row.employee.user?.id ?? null);
    assertEmployed(row.employee, toIsoDate(row.workDate));
    await lockOpenMonth(tx, row.employeeId, toIsoDate(row.workDate));
    const current = await findRecord(tx, row.employeeId, row.workDate);
    assertNoLeaveRequest(current, row.type as CorrectionInput["type"]);
    // 申請したあとで打刻や休暇の登録があると、古い内容で上書きしてしまう
    const isChanged =
      (current?.type ?? null) !== row.beforeType ||
      current?.clockInAt?.getTime() !== row.beforeClockInAt?.getTime() ||
      current?.clockOutAt?.getTime() !== row.beforeClockOutAt?.getTime() ||
      (current?.breakMinutes ?? 0) !== row.beforeBreakMinutes;
    if (isChanged) {
      throw new BusinessError("申請のあとで、この日の記録が変わっています。却下して、もう一度申請してもらってください。");
    }
    await applyCorrection(tx, context, row);
    await decide(tx, context, row, { to: "APPROVED", verb: "承認しました" });
    await notifyRequester(tx, context, row.requestedById, {
      title: "勤怠の修正が承認されました",
      body: labelOf(row),
      href: ownHref(row),
    });
  });
}

export async function rejectCorrection(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの修正だけ却下できます。");
    await decide(tx, context, row, { to: "REJECTED", verb: "却下しました", rejectionReason: reason });
    await notifyRequester(tx, context, row.requestedById, {
      title: "勤怠の修正が却下されました",
      body: `${labelOf(row)}: ${reason}`.slice(0, 500),
      href: ownHref(row),
    });
  });
}

export async function withdrawCorrection(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["PENDING"], "承認待ちの修正だけ取り下げられます。");
    if (context.actor && (await ownEmployeeId(tx, context)) !== row.employeeId) {
      throw new BusinessError("ほかの社員の申請は取り下げられません。");
    }
    await decide(tx, context, row, { to: "CANCELLED", verb: "取り下げました" });
  });
}
