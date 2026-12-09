import "server-only";
import type { EmployeeListParams } from "@/features/employees/schema";
import type { Prisma } from "@/generated/prisma/client";
import { codeNameKanaFilter } from "@/lib/search-text";
import { db } from "@/server/db";

/** 呼び出し側で employees.view を確認してから使うこと */

export const employeeInclude = {
  department: { select: { id: true, name: true } },
  workPattern: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeInclude;

export type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof employeeInclude }>;

function whereOf({ q, department, status }: EmployeeListParams): Prisma.EmployeeWhereInput {
  return {
    ...(q && { OR: [...codeNameKanaFilter(q), { position: { contains: q } }] }),
    ...(department !== "ALL" && { departmentId: department }),
    ...(status !== "all" && { retirementDate: status === "active" ? null : { not: null } }),
  };
}

const orderOf = ({ sort, dir }: EmployeeListParams): Prisma.EmployeeOrderByWithRelationInput[] => [
  { [sort]: dir },
  { id: "asc" },
];

export async function listEmployees(params: EmployeeListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.employee.count({ where }),
    db.employee.findMany({
      where,
      include: employeeInclude,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listEmployeesForExport(params: EmployeeListParams) {
  return db.employee.findMany({
    where: whereOf(params),
    include: employeeInclude,
    orderBy: orderOf(params),
  });
}

export async function getEmployee(id: string) {
  return db.employee.findUnique({
    where: { id },
    include: {
      ...employeeInclude,
      user: { select: { id: true, email: true, isActive: true, mustChangePassword: true } },
      customers: {
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, isActive: true },
      },
    },
  });
}
