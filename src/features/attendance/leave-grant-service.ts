import "server-only";
import { expiryOf, statutoryGrants } from "@/features/attendance/leave-balance";
import { getLeaveAccount } from "@/features/attendance/leave-queries";
import type { LeaveGrantInput } from "@/features/attendance/schema";
import type { Prisma } from "@/generated/prisma/client";
import { diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";

/** 有給休暇の付与。社員の行をロックし、休暇の申請と同時に残日数を変えないようにする */

const describeGrant = (row: { grantedOn: Date; expiresOn: Date; days: Prisma.Decimal; notes: string }) => ({
  日数: `${row.days}日`,
  使える期間: `${formatDate(row.grantedOn)}〜${formatDate(row.expiresOn)}`,
  備考: row.notes,
});

export async function grantLeave(context: ServiceContext, input: LeaveGrantInput) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "employees", input.employeeId);
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: input.employeeId } });
    const grantedOn = fromIsoDate(input.grantedOn);
    const message =
      grantedOn < employee.hireDate
        ? "入社日以降の日付を入力してください。"
        : input.grantedOn > businessToday(nowOf(context))
          ? "今日までの日付を入力してください。"
          : (await tx.leaveGrant.count({ where: { employeeId: employee.id, grantedOn } })) > 0
            ? "この日には、既に付与しています。"
            : null;
    if (message) throw new BusinessError(message, { grantedOn: message });
    const row = await tx.leaveGrant.create({
      data: {
        employeeId: employee.id,
        grantedOn,
        expiresOn: fromIsoDate(expiryOf(input.grantedOn)),
        days: input.days,
        notes: input.notes,
        createdById: context.actor?.id,
        createdAt: context.now,
      },
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "leaveGrant",
      entityId: employee.id,
      entityLabel: `${employee.code} ${employee.name}`,
      summary: `${employee.name}さんに、有給休暇を${row.days}日付与しました(${formatDate(grantedOn)})`,
      changes: diffDescriptions({}, describeGrant(row)),
    });
  });
}

/** 付与を取り消す。既に取った休暇に使っている付与は、取り消せない */
export async function removeLeaveGrant(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const found = await tx.leaveGrant.findUnique({ where: { id } });
    if (!found) return;
    await lockRow(tx, "employees", found.employeeId);
    const row = await tx.leaveGrant.findUnique({ where: { id }, include: { employee: true } });
    if (!row) return;
    const before = (await getLeaveAccount(tx, row.employeeId)).balance.shortage;
    await tx.leaveGrant.delete({ where: { id } });
    if ((await getLeaveAccount(tx, row.employeeId)).balance.shortage > before) {
      throw new BusinessError("この付与から、既に休暇を取っているか申請しているため、取り消せません。");
    }
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "leaveGrant",
      entityId: row.employeeId,
      entityLabel: `${row.employee.code} ${row.employee.name}`,
      summary: `${row.employee.name}さんの有給休暇の付与(${formatDate(row.grantedOn)} ${row.days}日)を取り消しました`,
      changes: removedDescription(describeGrant(row)),
    });
  });
}

/**
 * 入社日から決まる日数を、まとめて付与する。期限が過ぎた分は付与しない。
 * パートは週の勤務日数で日数が変わるため、1 人ずつ付与する。
 */
export async function grantStatutoryLeave(context: ServiceContext) {
  return db.$transaction(
    async (tx) => {
      const today = businessToday(nowOf(context));
      const employees = await tx.employee.findMany({
        where: {
          employmentType: { not: "PART_TIME" },
          hireDate: { lte: fromIsoDate(today) },
          OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(today) } }],
        },
        include: { leaveGrants: true },
        orderBy: { id: "asc" },
      });
      const rows = employees.flatMap((employee) => {
        const granted = new Set(employee.leaveGrants.map((row) => toIsoDate(row.grantedOn)));
        return statutoryGrants(toIsoDate(employee.hireDate), today)
          .filter((row) => expiryOf(row.grantedOn) >= today && !granted.has(row.grantedOn))
          .map((row) => ({ employee, ...row }));
      });
      if (rows.length === 0) return { message: "付与する日になった社員はいません。" };
      await tx.leaveGrant.createMany({
        data: rows.map(({ employee, grantedOn, days }) => ({
          employeeId: employee.id,
          grantedOn: fromIsoDate(grantedOn),
          expiresOn: fromIsoDate(expiryOf(grantedOn)),
          days,
          notes: "勤続年数による付与",
          createdById: context.actor?.id,
          createdAt: context.now,
        })),
        skipDuplicates: true,
      });
      for (const { employee, grantedOn, days } of rows) {
        await writeAudit(tx, context, {
          action: "CREATE",
          entityType: "leaveGrant",
          entityId: employee.id,
          entityLabel: `${employee.code} ${employee.name}`,
          summary: `${employee.name}さんに、有給休暇を${days}日付与しました(${formatDate(fromIsoDate(grantedOn))})`,
          changes: { 日数: { before: "", after: `${days}日` } },
        });
      }
      const people = new Set(rows.map((row) => row.employee.id)).size;
      return { message: `${people}名に有給休暇を付与しました` };
    },
    { timeout: 20_000 },
  );
}
