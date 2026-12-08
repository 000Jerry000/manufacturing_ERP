import "server-only";
import type { Column } from "@/lib/audit";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";

/** 部署と、所属する社員の数。退職した社員は、在籍中の社員と分けて数える */
export async function listDepartmentUsage(today = businessToday()) {
  const retired = { retirementDate: { lt: fromIsoDate(today) } };
  const [departments, former] = await Promise.all([
    db.department.findMany({
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, updatedAt: true, _count: { select: { employees: true } } },
    }),
    db.employee.groupBy({ by: ["departmentId"], where: retired, _count: true }),
  ]);
  return departments.map(({ _count, ...row }, index) => {
    const left = former.find((group) => group.departmentId === row.id)?._count ?? 0;
    return { ...row, order: index + 1, active: _count.employees - left, retired: left };
  });
}

export type DepartmentRow = Awaited<ReturnType<typeof listDepartmentUsage>>[number];

export const DEPARTMENT_COLUMNS: readonly Column<DepartmentRow>[] = [
  ["表示順", (row) => String(row.order), "number"],
  ["部署名", (row) => row.name],
  ["在籍中の社員(名)", (row) => String(row.active), "number"],
  ["退職した社員(名)", (row) => String(row.retired), "number"],
];
