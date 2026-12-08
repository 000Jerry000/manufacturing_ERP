import "server-only";
import type { DepartmentsInput } from "@/features/departments/schema";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

type Names = { before: string; after: string };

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
      include: { _count: { select: { employees: true, productionOrders: true, purchaseRequests: true, workLogs: true } } },
    });

    const keptIds = new Set(departments.map((row) => row.departmentId).filter(Boolean));
    if ([...keptIds].some((id) => !before.some((row) => row.id === id))) {
      throw new BusinessError("ほかの利用者が部署を変更しました。画面を再読み込みしてください。");
    }
    const removed = before.filter((row) => !keptIds.has(row.id));
    for (const { name, _count: used } of removed) {
      const reason =
        used.employees > 0
          ? `「${name}」には社員が${used.employees}名登録されているため`
          : used.productionOrders > 0
            ? `「${name}」が担当した製造指示があるため`
            : used.purchaseRequests > 0
              ? `「${name}」が出した購買依頼があるため`
              : used.workLogs > 0
                ? `「${name}」の作業実績があるため`
                : null;
      if (reason) throw new BusinessError(`${reason}、削除できません。名前を変えることはできます。`);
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
    const audit = (action: "CREATE" | "UPDATE" | "DELETE", id: string, label: string, summary: string, names: Names) =>
      writeAudit(tx, context, {
        action,
        entityType: "department",
        entityId: id,
        entityLabel: label,
        summary,
        changes: { 部署名: names },
      });
    for (const row of removed) {
      await audit("DELETE", row.id, row.name, `部署「${row.name}」を削除しました`, { before: row.name, after: "" });
    }
    for (const [index, { departmentId, name }] of departments.entries()) {
      const data = { name, sortOrder: (index + 1) * 10 };
      if (!departmentId) {
        const { id } = await tx.department.create({ data });
        await audit("CREATE", id, name, `部署「${name}」を登録しました`, { before: "", after: name });
        continue;
      }
      await tx.department.update({ where: { id: departmentId }, data });
      const previous = before.find((row) => row.id === departmentId)!.name;
      if (previous === name) continue;
      await audit("UPDATE", departmentId, name, `部署「${previous}」の名前を「${name}」に変更しました`, {
        before: previous,
        after: name,
      });
    }

    // 残っている部署どうしの並びが変わったときだけ、表示順の変更として残す
    const kept = departments.filter((row) => row.departmentId);
    const orderBefore = before.filter((row) => keptIds.has(row.id));
    if (kept.every((row, index) => row.departmentId === orderBefore[index]?.id)) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "department",
      entityLabel: "部署の表示順",
      summary: "部署の表示順を変更しました",
      changes: {
        表示順: {
          before: orderBefore.map((row) => row.name).join("、"),
          after: kept.map((row) => row.name).join("、"),
        },
      },
    });
  });
}
