import "server-only";
import type { CompletionListParams } from "@/features/completions/schema";
import { passedQuantity } from "@/features/inspections/columns";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, endOfBusinessDay, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で productionOrders.view を確認してから使うこと */

const include = {
  item: { select: { id: true, code: true, name: true, unit: true } },
  department: { select: { name: true } },
  lot: { select: { id: true, number: true } },
  salesOrderLine: {
    select: { quantity: true, salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } } },
  },
  inspections: {
    where: { type: "FINAL", status: { not: "CANCELLED" } },
    select: {
      id: true,
      number: true,
      status: true,
      quantity: true,
      defectQuantity: true,
      requestedById: true,
      warehouse: { select: { name: true } },
    },
  },
  operations: { orderBy: { sequence: "desc" }, take: 1, select: { goodQuantity: true, completedAt: true } },
  costs: { where: { cancelledAt: null }, select: { totalCost: true } },
} satisfies Prisma.ProductionOrderInclude;

type Row = Prisma.ProductionOrderGetPayload<{ include: typeof include }>;

function whereOf({ q, view, department, from, to }: CompletionListParams): Prisma.ProductionOrderWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { salesOrderLine: { salesOrder: { number: { contains: halfWidth, mode: "insensitive" } } } },
        { salesOrderLine: { salesOrder: { customer: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    }),
    ...(department !== "ALL" && { departmentId: department }),
    ...(view === "WAITING"
      ? { status: "INSPECTION" }
      : {
          status: "COMPLETED",
          completedAt: { ...(from && { gte: startOfBusinessDay(from) }), ...(to && { lt: endOfBusinessDay(to) }) },
        }),
  };
}

const orderOf = ({ sort, dir }: CompletionListParams): Prisma.ProductionOrderOrderByWithRelationInput[] => [
  sort === "completedAt" ? { completedAt: { sort: dir, nulls: "last" } } : { [sort]: dir },
  { number: "desc" },
];

/** 完成前の分は、最後の工程の良品数と、最終検査の合格数から、完成する数を見込む */
function toCompletion(row: Row) {
  const inspection = row.inspections[0] ?? null;
  const finished = row.operations[0];
  const expected = inspection ? passedQuantity(inspection) : toDecimal(finished?.goodQuantity ?? 0);
  const quantity = row.status === "COMPLETED" ? toDecimal(row.completedQuantity) : expected;
  return {
    ...row,
    inspection,
    /** 最後の工程が終わった日時 */
    finishedAt: finished?.completedAt ?? null,
    producedQuantity: quantity,
    /** 製造数に対する完成数の割合(%) */
    yieldPercent: quantity.mul(100).div(toDecimal(row.quantity)).toDecimalPlaces(1).toFixed(1),
    isLate: toIsoDate(row.dueDate) < (row.completedAt ? businessToday(row.completedAt) : businessToday()),
  };
}

export type CompletionRow = ReturnType<typeof toCompletion>;

export async function listCompletions(params: CompletionListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.productionOrder.count({ where }),
    db.productionOrder.findMany({ where, include, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows: rows.map(toCompletion) };
}

export async function listCompletionsForExport(params: CompletionListParams) {
  const rows = await db.productionOrder.findMany({ where: whereOf(params), include, orderBy: orderOf(params) });
  return rows.map(toCompletion);
}
