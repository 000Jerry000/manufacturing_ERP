import "server-only";
import type { WorkLogListParams } from "@/features/work-logs/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatTime, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で workLogs.view を確認してから使うこと。原価の表示には canViewLaborCost も必要 */

export const workLogInclude = {
  employee: { select: { id: true, code: true, name: true } },
  department: { select: { name: true } },
  defectCategory: { select: { name: true } },
  createdBy: { select: { name: true } },
  operation: {
    include: {
      process: { select: { name: true } },
      productionOrder: { select: { id: true, number: true, status: true, item: { select: { code: true, name: true, unit: true } } } },
    },
  },
} satisfies Prisma.WorkLogInclude;

export type WorkLogRow = Prisma.WorkLogGetPayload<{ include: typeof workLogInclude }>;

function whereOf({ q, process, department, type, status, from, to }: WorkLogListParams): Prisma.WorkLogWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { employee: { code: { contains: halfWidth, mode: "insensitive" } } },
        { employee: { name: { contains: q, mode: "insensitive" } } },
        { operation: { productionOrder: { number: { contains: halfWidth, mode: "insensitive" } } } },
        { operation: { productionOrder: { item: { code: { contains: halfWidth, mode: "insensitive" } } } } },
        { operation: { productionOrder: { item: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    }),
    ...(process !== "ALL" && { operation: { processId: process } }),
    ...(department !== "ALL" && { departmentId: department }),
    ...(type !== "ALL" && { workType: type }),
    ...(status === "ACTIVE" && { cancelledAt: null }),
    ...(status === "RUNNING" && { cancelledAt: null, minutes: null }),
    ...(status === "CANCELLED" && { cancelledAt: { not: null } }),
    workDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: WorkLogListParams): Prisma.WorkLogOrderByWithRelationInput[] => [
  sort === "minutes" ? { minutes: { sort: dir, nulls: "last" } } : { [sort]: dir },
  { id: "desc" },
];

export async function listWorkLogs(params: WorkLogListParams) {
  const where = whereOf(params);
  const [total, totals, rows] = await Promise.all([
    db.workLog.count({ where }),
    db.workLog.aggregate({
      where: { AND: [where, { cancelledAt: null }] },
      _sum: { minutes: true, standardMinutes: true, overtimeMinutes: true },
    }),
    db.workLog.findMany({ where, include: workLogInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  const { minutes, standardMinutes, overtimeMinutes } = totals._sum;
  return {
    total,
    minutes: minutes ?? 0,
    standardMinutes: standardMinutes?.toNumber() ?? 0,
    overtimeMinutes: overtimeMinutes ?? 0,
    rows,
  };
}

export async function listWorkLogsForExport(params: WorkLogListParams) {
  return db.workLog.findMany({ where: whereOf(params), include: workLogInclude, orderBy: orderOf(params) });
}

export async function listWorkLogsOf(productionOrderId: string) {
  return db.workLog.findMany({
    where: { operation: { productionOrderId } },
    include: workLogInclude,
    orderBy: [{ workDate: "desc" }, { id: "desc" }],
  });
}

/** ログイン中の利用者が、いま進めている作業 */
export async function getRunningWork(userId: string) {
  return db.workLog.findFirst({
    where: { employee: { user: { id: userId } }, minutes: null, cancelledAt: null },
    include: workLogInclude,
  });
}

/** 呼び出し側で workLogs.view を確認してから使うこと */
export async function getWorkLog(id: string) {
  return db.workLog.findUnique({
    where: { id },
    include: { ...workLogInclude, cancelledBy: { select: { name: true } } },
  });
}

/** 今日の最後の作業が終わった時刻。まだなければ始業時刻。続けて入力するときの初期値にする */
export async function nextStartTime(employeeId?: string) {
  const last =
    employeeId &&
    (await db.workLog.findFirst({
      where: { employeeId, cancelledAt: null, workDate: fromIsoDate(businessToday()), endedAt: { not: null } },
      orderBy: { endedAt: "desc" },
    }));
  if (last && last.endedAt) return formatTime(last.endedAt);
  return (await db.companySetting.findUniqueOrThrow({ where: { id: 1 } })).workStartTime;
}

export async function getOwnEmployee(userId: string) {
  return db.employee.findFirst({ where: { user: { id: userId } }, select: { id: true, code: true, name: true } });
}

/** 作業を登録できる工程。検査待ちの指示書では、記録もれの時間だけを登録できる */
export const openOperationWhere = {
  isOutsourced: false,
  productionOrder: { status: { in: ["RELEASED", "IN_PROGRESS", "INSPECTION"] } },
} satisfies Prisma.ProductionOrderOperationWhereInput;

const operationOptionInclude = {
  process: { select: { name: true } },
  productionOrder: { select: { number: true, item: { select: { name: true, unit: true } } } },
  assignee: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ProductionOrderOperationInclude;

type OperationOptionRow = Prisma.ProductionOrderOperationGetPayload<{ include: typeof operationOptionInclude }>;

const toOperationOption = ({ id, process, productionOrder }: OperationOptionRow) => ({
  id,
  code: productionOrder.number,
  name: process.name,
  description: productionOrder.item.name,
  unit: productionOrder.item.unit,
});

export async function searchOperations(query: string) {
  const halfWidth = query.normalize("NFKC");
  const rows = await db.productionOrderOperation.findMany({
    where: {
      ...openOperationWhere,
      ...(query && {
        OR: [
          { productionOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
          { productionOrder: { item: { name: { contains: query, mode: "insensitive" } } } },
          { process: { name: { contains: query, mode: "insensitive" } } },
        ],
      }),
    },
    include: operationOptionInclude,
    orderBy: [{ plannedStart: "asc" }, { productionOrder: { number: "asc" } }, { sequence: "asc" }],
    take: 20,
  });
  return rows.map(toOperationOption);
}

export async function getOperationOption(id: string) {
  const row = await db.productionOrderOperation.findFirst({
    where: { id, ...openOperationWhere },
    include: operationOptionInclude,
  });
  return row && { ...toOperationOption(row), assignee: row.assignee };
}
