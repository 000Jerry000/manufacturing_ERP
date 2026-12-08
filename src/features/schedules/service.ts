import "server-only";
import { ATTENDANCE_MONTH_STATUS } from "@/features/attendance/schema";
import { loadCalendar } from "@/features/calendar/service";
import { PATTERN_COLUMNS } from "@/features/schedules/columns";
import { isEmployedOn } from "@/features/schedules/queries";
import {
  type CreatePatternInput,
  SHIFT_DAY_LABELS,
  SHIFT_OFF,
  SHIFT_USUAL,
  type SetShiftsInput,
  type UpdatePatternInput,
} from "@/features/schedules/schema";
import type { Prisma } from "@/generated/prisma/client";
import { describe, diffDescriptions } from "@/lib/audit";
import { formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { datesBetween, monthLabel } from "@/lib/work-calendar";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle } from "@/server/masters";

type Tx = Prisma.TransactionClient;

async function assertUniquePattern(tx: Tx, key: "code" | "name", value: string, exceptId?: string) {
  const found = await tx.workPattern.findFirst({ where: { [key]: value, id: { not: exceptId } } });
  if (!found) return;
  const message = key === "code" ? "このコードは既に使われています。" : "この名前は既に使われています。";
  throw new BusinessError(message, { [key]: message });
}

export async function createPattern(context: ServiceContext, input: CreatePatternInput) {
  await db.$transaction(async (tx) => {
    await assertUniquePattern(tx, "code", input.code);
    await assertUniquePattern(tx, "name", input.name);
    const row = await tx.workPattern.create({ data: input }).catch((error: unknown) => {
      if (isUniqueViolation(error)) throw new BusinessError("同じコードか名前の勤務パターンが、既にあります。");
      throw error;
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "workPattern",
      entityId: row.id,
      entityLabel: row.name,
      summary: `勤務パターン「${row.name}」を登録しました`,
      changes: diffDescriptions({}, describe(PATTERN_COLUMNS, row)),
    });
  });
}

export async function updatePattern(context: ServiceContext, { id, version, ...input }: UpdatePatternInput) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "work_patterns", id, version);
    await assertUniquePattern(tx, "name", input.name, id);
    const before = await tx.workPattern.findUniqueOrThrow({ where: { id } });
    const after = await tx.workPattern.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
    const changes = diffDescriptions(describe(PATTERN_COLUMNS, before), describe(PATTERN_COLUMNS, after));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "workPattern",
      entityId: id,
      entityLabel: after.name,
      summary: `勤務パターン「${after.name}」を変更しました`,
      changes,
    });
  });
}

export const patternLifecycle = defineLifecycle({
  table: "work_patterns",
  entityType: "workPattern",
  noun: "勤務パターン",
  statusLabels: { active: "使用中", inactive: "使用停止" },
  find: (tx, id) => tx.workPattern.findUnique({ where: { id } }),
  describe: (row) => describe(PATTERN_COLUMNS, row),
  setActive: async (tx, id, isActive) => {
    if (!isActive && (await tx.employee.count({ where: { workPatternId: id, retirementDate: null } })) > 0) {
      throw new BusinessError("いつもの勤務にしている社員がいるため、使用停止にできません。先に、社員の登録内容を変更してください。");
    }
    return tx.workPattern.update({ where: { id }, data: { isActive, version: { increment: 1 } } });
  },
  remove: (tx, id) => tx.workPattern.delete({ where: { id } }),
});

/** 新しく選べるのは、使用中の勤務パターンだけ */
export async function assertSelectablePattern(tx: Tx, id: string | null, currentId: string | null, field: string) {
  if (!id || id === currentId) return;
  const row = await tx.workPattern.findUnique({ where: { id } });
  if (row?.isActive) return;
  const message = "使用中の勤務パターンを選択してください。";
  throw new BusinessError(message, { [field]: message });
}

/** 期間中の勤務予定を登録する。部署を選ぶと、在籍している全員に登録する */
export async function setShifts(context: ServiceContext, input: SetShiftsInput) {
  return db.$transaction(async (tx) => {
    const { target, from, to, pattern, notes } = input;
    const isDepartment = target.startsWith("D:");
    const employees = await tx.employee.findMany({
      where: {
        ...(isDepartment ? { departmentId: target.slice(2) } : { id: target }),
        hireDate: { lte: fromIsoDate(to) },
        OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(from) } }],
      },
      orderBy: { id: "asc" },
    });
    if (employees.length === 0) {
      const message = "この期間に在籍している社員がいません。";
      throw new BusinessError(message, { target: message });
    }
    const patternId = pattern === SHIFT_USUAL || pattern === SHIFT_OFF ? null : pattern;
    await assertSelectablePattern(tx, patternId, null, "pattern");
    const calendar = await loadCalendar(tx);
    const dates = datesBetween(from, to).filter(
      // いつもの勤務に戻すときは、休業日に登録した予定も消す
      (date) => input.days === "ALL" || pattern === SHIFT_USUAL || calendar.isWorking(date),
    );
    if (dates.length === 0) {
      const message = "期間の中に、稼働日がありません。";
      throw new BusinessError(message, { to: message });
    }
    const ids = employees.map((row) => row.id);
    await assertOpenMonths(tx, ids, dates);

    const period = { in: dates.map(fromIsoDate) };
    // いつもの勤務に戻すと、休業日に登録した勤務も休みになる
    const isOff = (date: string) => pattern === SHIFT_OFF || (pattern === SHIFT_USUAL && !calendar.isWorking(date));
    await assertNoLeave(tx, ids, dates.filter(isOff));
    await tx.employeeShift.deleteMany({ where: { employeeId: { in: ids }, workDate: period } });
    const rows =
      pattern === SHIFT_USUAL
        ? []
        : employees.flatMap((employee) =>
            dates
              .filter((date) => isEmployedOn(employee, date))
              .map((date) => ({
                employeeId: employee.id,
                workDate: fromIsoDate(date),
                workPatternId: patternId,
                notes,
                createdAt: context.now,
              })),
          );
    await tx.employeeShift.createMany({ data: rows });

    const patternName =
      pattern === SHIFT_USUAL
        ? "いつもの勤務"
        : pattern === SHIFT_OFF
          ? "休み"
          : (await tx.workPattern.findUniqueOrThrow({ where: { id: pattern } })).name;
    const who = isDepartment
      ? `${(await tx.department.findUniqueOrThrow({ where: { id: target.slice(2) } })).name}の${employees.length}人`
      : `${employees[0]!.name}さん`;
    const periodText = from === to ? formatDate(fromIsoDate(from)) : `${formatDate(fromIsoDate(from))}〜${formatDate(fromIsoDate(to))}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "employeeShift",
      entityId: isDepartment ? target.slice(2) : target,
      entityLabel: `${who} ${periodText}`,
      summary: `${who}の${periodText}の勤務予定を「${patternName}」にしました`,
      changes: {
        勤務: { before: "", after: patternName },
        対象の日: { before: "", after: `${SHIFT_DAY_LABELS[input.days]}(${dates.length}日)` },
        ...(notes && { 備考: { before: "", after: notes } }),
      },
    });
    return { message: `${who}の勤務予定を「${patternName}」にしました(${dates.length}日分)` };
  });
}

/** 申請や承認が済んだ勤怠と食い違わないように、その月の予定は変えない */
async function assertOpenMonths(tx: Tx, employeeIds: string[], dates: string[]) {
  const months = [...new Set(dates.map((date) => `${date.slice(0, 7)}-01`))].map(fromIsoDate);
  const closed = await tx.attendanceMonth.findFirst({
    where: { employeeId: { in: employeeIds }, month: { in: months }, status: { not: "OPEN" } },
    include: { employee: { select: { name: true } } },
  });
  if (!closed) return;
  throw new BusinessError(
    `${closed.employee.name}さんの${monthLabel(toIsoDate(closed.month).slice(0, 7))}の勤怠は${ATTENDANCE_MONTH_STATUS[closed.status].label}のため、勤務予定を変更できません。`,
  );
}

/** 休暇の日数は勤務する日で数えるため、休暇のある日を休みに変えない */
async function assertNoLeave(tx: Tx, employeeIds: string[], dates: string[]) {
  const leave = await tx.attendanceRecord.findFirst({
    where: { employeeId: { in: employeeIds }, workDate: { in: dates.map(fromIsoDate) }, leaveRequestId: { not: null } },
    include: { employee: { select: { name: true } } },
  });
  if (leave) {
    throw new BusinessError(
      `${leave.employee.name}さんは${formatDate(leave.workDate)}に休暇を取る予定です。先に休暇を取り消してください。`,
    );
  }
}
