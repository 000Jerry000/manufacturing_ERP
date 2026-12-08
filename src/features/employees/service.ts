import "server-only";
import { EMPLOYEE_COLUMNS } from "@/features/employees/columns";
import { employeeInclude } from "@/features/employees/queries";
import type { CreateEmployeeInput, EmployeeInput } from "@/features/employees/schema";
import { assertSelectablePattern } from "@/features/schedules/service";
import { lockAdministrators, setUserActiveIn } from "@/features/users/service";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { formatDate, fromIsoDate } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db, isForeignKeyViolation } from "@/server/db";
import { lockRow } from "@/server/locks";
import { rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

export async function createEmployee(context: ServiceContext, input: CreateEmployeeInput) {
  return db
    .$transaction(async (tx) => {
      await assertSelectablePattern(tx, input.workPatternId, null, "workPatternId");
      const code =
        input.code ||
        (await nextMasterCode(tx, {
          key: "employee",
          prefix: "E",
          digits: 4,
          isTaken: async (value) => (await tx.employee.count({ where: { code: value } })) > 0,
        }));
      const row = await tx.employee.create({
        data: { ...input, code, hireDate: fromIsoDate(input.hireDate) },
        include: employeeInclude,
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "employee",
        entityId: row.id,
        entityLabel: `${row.code} ${row.name}`,
        summary: `社員「${row.code} ${row.name}」を登録しました`,
        changes: diffDescriptions({}, describe(EMPLOYEE_COLUMNS, row)),
      });
      return { id: row.id, code: row.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateEmployee(
  context: ServiceContext,
  id: string,
  version: number,
  input: EmployeeInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "employees", id, version);
    const before = await tx.employee.findUniqueOrThrow({ where: { id }, include: employeeInclude });
    const hireDate = fromIsoDate(input.hireDate);
    if (before.retirementDate && hireDate > before.retirementDate) {
      const message = "入社日は退職日以前にしてください。";
      throw new BusinessError(message, { hireDate: message });
    }
    await assertSelectablePattern(tx, input.workPatternId, before.workPatternId, "workPatternId");
    const after = await tx.employee.update({
      where: { id },
      data: { ...input, hireDate, version: { increment: 1 } },
      include: employeeInclude,
    });
    const changes = diffDescriptions(
      describe(EMPLOYEE_COLUMNS, before),
      describe(EMPLOYEE_COLUMNS, after),
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "employee",
      entityId: id,
      entityLabel: `${after.code} ${after.name}`,
      summary: `社員「${after.code} ${after.name}」を変更しました`,
      changes,
    });
  });
}

/**
 * 退職処理。ひも付いたログインアカウントも同時に利用停止にし、退職者が使い続けられることを防ぐ。
 * 管理者アカウントの停止は、人事の権限だけでは行えない。
 */
export async function retireEmployee(context: ServiceContext, id: string, retirementDate: string) {
  await db.$transaction(async (tx) => {
    await lockAdministrators(tx);
    await lockRow(tx, "employees", id);
    const employee = await tx.employee.findUniqueOrThrow({
      where: { id },
      include: { user: { include: { roles: { include: { role: true } } } } },
    });
    if (employee.retirementDate) throw new BusinessError("この社員は既に退職処理が済んでいます。");
    const date = fromIsoDate(retirementDate);
    if (date < employee.hireDate) {
      const message = "退職日は入社日以降の日付にしてください。";
      throw new BusinessError(message, { retirementDate: message });
    }

    const { user } = employee;
    if (user?.isActive) {
      const isAdministrator = user.roles.some(({ role }) => role.code === "ADMIN");
      if (isAdministrator && context.actor && !context.actor.isAdmin) {
        throw new BusinessError(
          "この社員はシステム管理者です。先にシステム管理者へ、ロールの変更を依頼してください。",
        );
      }
      await setUserActiveIn(tx, context, user.id, false);
    }

    await tx.employee.update({
      where: { id },
      data: { retirementDate: date, version: { increment: 1 } },
    });
    await writeAudit(tx, context, {
      action: "STATUS_CHANGE",
      entityType: "employee",
      entityId: id,
      entityLabel: `${employee.code} ${employee.name}`,
      summary: `社員「${employee.code} ${employee.name}」の退職処理を行いました`,
      changes: { 退職日: { before: "", after: formatDate(date) } },
    });
  });
}

/** 退職処理の取り消し。ログインアカウントは自動では再開しない */
export async function reinstateEmployee(context: ServiceContext, id: string) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "employees", id);
    const employee = await tx.employee.findUniqueOrThrow({ where: { id } });
    if (!employee.retirementDate) return;
    await tx.employee.update({
      where: { id },
      data: { retirementDate: null, version: { increment: 1 } },
    });
    await writeAudit(tx, context, {
      action: "STATUS_CHANGE",
      entityType: "employee",
      entityId: id,
      entityLabel: `${employee.code} ${employee.name}`,
      summary: `社員「${employee.code} ${employee.name}」の退職処理を取り消しました`,
      changes: { 退職日: { before: formatDate(employee.retirementDate), after: "" } },
    });
  });
}

export async function removeEmployee(context: ServiceContext, id: string) {
  try {
    await db.$transaction(async (tx) => {
      await lockRow(tx, "employees", id);
      const employee = await tx.employee.delete({ where: { id }, include: employeeInclude });
      await writeAudit(tx, context, {
        action: "DELETE",
        entityType: "employee",
        entityId: id,
        entityLabel: `${employee.code} ${employee.name}`,
        summary: `社員「${employee.code} ${employee.name}」を削除しました`,
        changes: removedDescription(describe(EMPLOYEE_COLUMNS, employee)),
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new BusinessError(
        "この社員は、利用者、得意先の営業担当、製造の担当などとして登録されているため削除できません。退職した場合は「退職処理」を行ってください。",
      );
    }
    throw error;
  }
}
