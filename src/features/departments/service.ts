import "server-only";
import type { DepartmentsInput } from "@/features/departments/schema";
import { diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

export async function listDepartments() {
  const rows = await db.department.findMany({
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { employees: true } } },
  });
  return rows.map((row) => ({ id: row.id, name: row.name, employeeCount: row._count.employees }));
}

/** 部署の一覧を、渡された内容と並び順に置き換える */
export async function saveDepartments(context: ServiceContext, { departments }: DepartmentsInput) {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('departments'))`;
    const before = await tx.department.findMany({
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { employees: true, productionOrders: true, purchaseRequests: true } } },
    });

    const keptIds = new Set(departments.map((row) => row.departmentId).filter(Boolean));
    if ([...keptIds].some((id) => !before.some((row) => row.id === id))) {
      throw new BusinessError("ほかの利用者が部署を変更しました。画面を再読み込みしてください。");
    }
    const removed = before.filter((row) => !keptIds.has(row.id));
    const inUse = removed.find((row) => row._count.employees > 0);
    if (inUse) {
      throw new BusinessError(
        `「${inUse.name}」には社員が${inUse._count.employees}名登録されているため、削除できません。`,
      );
    }
    const assigned = removed.find((row) => row._count.productionOrders > 0);
    if (assigned) {
      throw new BusinessError(`「${assigned.name}」が担当した製造指示があるため、削除できません。名前を変えることはできます。`);
    }
    const requester = removed.find((row) => row._count.purchaseRequests > 0);
    if (requester) {
      throw new BusinessError(`「${requester.name}」が出した購買依頼があるため、削除できません。名前を変えることはできます。`);
    }
    await tx.department.deleteMany({ where: { id: { in: removed.map((row) => row.id) } } });

    // 名前を入れ替えた場合に一意制約と衝突しないよう、変更する行をいったん仮の名前にする
    const renamed = departments.filter(
      (row) => row.departmentId && before.find((b) => b.id === row.departmentId)?.name !== row.name,
    );
    for (const row of renamed) {
      await tx.department.update({
        where: { id: row.departmentId },
        data: { name: `#${row.departmentId}` },
      });
    }
    for (const [index, row] of departments.entries()) {
      const data = { name: row.name, sortOrder: (index + 1) * 10 };
      if (row.departmentId) {
        await tx.department.update({ where: { id: row.departmentId }, data });
      } else {
        await tx.department.create({ data });
      }
    }

    const changes = diffDescriptions(
      { "部署(表示順)": before.map((row) => row.name).join("、") },
      { "部署(表示順)": departments.map((row) => row.name).join("、") },
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "department",
      summary: `部署の一覧を変更しました(${departments.length}件)`,
      changes,
    });
  });
}
