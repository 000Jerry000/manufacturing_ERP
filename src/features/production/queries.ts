import "server-only";
import { OPEN_PRODUCTION_STATUSES, type ProductionListParams } from "@/features/production/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { type WorkCalendar, datesBetween } from "@/lib/work-calendar";
import { type DbClient, db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で productionOrders.view か productionPlans.view を確認してから使うこと */

const salesOrderLineSelect = {
  select: {
    id: true,
    lineNumber: true,
    quantity: true,
    unit: true,
    dueDate: true,
    salesOrder: { select: { id: true, number: true, subject: true, customer: { select: { id: true, name: true } } } },
  },
} satisfies Prisma.ProductionOrder$salesOrderLineArgs;

const listInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, product: { select: { drawingNumber: true } } } },
  salesOrderLine: salesOrderLineSelect,
  department: { select: { id: true, name: true } },
  manager: { select: { id: true, code: true, name: true } },
  operations: {
    orderBy: { sequence: "asc" },
    include: { process: { select: { id: true, name: true } }, assignee: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ProductionOrderInclude;

export const productionOrderInclude = {
  item: { include: { product: true } },
  salesOrderLine: salesOrderLineSelect,
  department: { select: { id: true, name: true } },
  manager: { select: { id: true, code: true, name: true } },
  lot: { select: { id: true, number: true } },
  bom: { select: { id: true, revision: true } },
  routing: { select: { id: true, revision: true } },
  createdBy: { select: { name: true } },
  releasedBy: { select: { name: true } },
  materials: { orderBy: { lineNumber: "asc" }, include: { item: true } },
  purchaseOrders: {
    where: { status: { not: "CANCELLED" } },
    orderBy: { number: "asc" },
    select: {
      id: true,
      number: true,
      status: true,
      subtotal: true,
      supplier: { select: { name: true } },
      lines: { orderBy: { lineNumber: "asc" }, select: { name: true, receivedQuantity: true } },
    },
  },
  operations: {
    orderBy: { sequence: "asc" },
    include: {
      process: true,
      supplier: { select: { id: true, code: true, name: true } },
      assignee: { select: { id: true, code: true, name: true } },
      purchaseOrderLines: {
        where: { purchaseOrder: { status: { not: "CANCELLED" } } },
        select: { id: true, purchaseOrder: { select: { id: true, number: true, status: true } } },
      },
    },
  },
} satisfies Prisma.ProductionOrderInclude;

export type ProductionOrderRow = Prisma.ProductionOrderGetPayload<{ include: typeof listInclude }>;
export type ProductionOrderDetail = Prisma.ProductionOrderGetPayload<{ include: typeof productionOrderInclude }>;

/** 完成前のうち、必要日を過ぎたもの */
export const lateProductionOrders = (today = businessToday()): Prisma.ProductionOrderWhereInput => ({
  status: { in: [...OPEN_PRODUCTION_STATUSES] },
  dueDate: { lt: fromIsoDate(today) },
});

function statusWhere(status: ProductionListParams["status"]): Prisma.ProductionOrderWhereInput {
  if (status === "ALL") return {};
  if (status === "LATE") return lateProductionOrders();
  return { status: status === "OPEN" ? { in: [...OPEN_PRODUCTION_STATUSES] } : status };
}

function whereOf({ q, department, priority, status, dueFrom, dueTo }: ProductionListParams): Prisma.ProductionOrderWhereInput {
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
    AND: statusWhere(status),
    ...(department !== "ALL" && { departmentId: department }),
    ...(priority !== "ALL" && { priority }),
    dueDate: dateRange(dueFrom, dueTo),
  };
}

const orderOf = ({ sort, dir }: ProductionListParams): Prisma.ProductionOrderOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "asc" },
];

export async function listProductionOrders(params: ProductionListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.productionOrder.count({ where }),
    db.productionOrder.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listProductionOrdersForExport(params: ProductionListParams) {
  return db.productionOrder.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getProductionOrder(id: string) {
  return db.productionOrder.findUnique({ where: { id }, include: productionOrderInclude });
}

/** 完成も取消もしていない、すべての計画と指示書 */
export async function listOpenProductionOrders(department = "ALL") {
  return db.productionOrder.findMany({
    where: {
      status: { in: [...OPEN_PRODUCTION_STATUSES] },
      ...(department !== "ALL" && { departmentId: department }),
    },
    include: listInclude,
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
  });
}

/** 期間に予定が重なる、未完了の計画と指示書 */
export async function listSchedule(from: string, to: string) {
  return db.productionOrder.findMany({
    where: {
      status: { in: [...OPEN_PRODUCTION_STATUSES] },
      plannedStart: { lte: fromIsoDate(to) },
      plannedEnd: { gte: fromIsoDate(from) },
    },
    include: listInclude,
    orderBy: [{ plannedStart: "asc" }, { dueDate: "asc" }, { number: "asc" }],
  });
}

export type ProcessLoad = {
  id: string;
  name: string;
  dailyCapacityMinutes: number;
  /** 日付ごとの予定時間(分)。期間の外は含めない */
  minutes: Map<string, number>;
};

/** 工程の予定時間を割り振る稼働日。計画を立てたあとで休業日にした場合も、予定が消えないようにする */
export function workingDatesOf(start: string, end: string, calendar: WorkCalendar): string[] {
  const days = datesBetween(start, end).filter((date) => calendar.isWorking(date));
  return days.length > 0 ? days : [start];
}

/** 工程ごと・日ごとの予定時間。複数日の工程は、稼働日に均等に割り振る */
export async function listProcessLoads(
  from: string,
  to: string,
  calendar: WorkCalendar,
  /** 作り直す計画など、負荷に含めない指示書 */
  excludeOrderId?: string,
): Promise<ProcessLoad[]> {
  const processes = await db.process.findMany({
    where: { isOutsourced: false, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
  const operations = await db.productionOrderOperation.findMany({
    where: {
      isOutsourced: false,
      status: { not: "COMPLETED" },
      plannedStart: { lte: fromIsoDate(to) },
      plannedEnd: { gte: fromIsoDate(from) },
      productionOrder: { status: { in: [...OPEN_PRODUCTION_STATUSES] }, id: { not: excludeOrderId } },
    },
    select: { processId: true, plannedMinutes: true, plannedStart: true, plannedEnd: true },
  });
  const loads = processes.map(({ id, name, dailyCapacityMinutes }) => ({
    id,
    name,
    dailyCapacityMinutes,
    minutes: new Map<string, number>(),
  }));
  for (const operation of operations) {
    const load = loads.find((row) => row.id === operation.processId);
    if (!load) continue;
    const start = toIsoDate(operation.plannedStart);
    const end = toIsoDate(operation.plannedEnd);
    const targets = workingDatesOf(start, end, calendar);
    for (const date of targets) {
      if (date < from || date > to) continue;
      load.minutes.set(date, (load.minutes.get(date) ?? 0) + operation.plannedMinutes.toNumber() / targets.length);
    }
  }
  return loads;
}

/** 使用中で、工程が 1 つ以上ある工程順序 */
const hasSteps = { isCurrent: true, steps: { some: {} } } satisfies Prisma.RoutingWhereInput;

/** 計画から、受注に回せる数を求めるための項目 */
const plannedOutput = {
  id: true,
  number: true,
  status: true,
  quantity: true,
  completedQuantity: true,
  operations: { select: { defectQuantity: true } },
} satisfies Prisma.ProductionOrderSelect;

export const orderLineInclude = {
  item: {
    select: {
      id: true,
      code: true,
      name: true,
      leadTimeDays: true,
      product: { select: { routings: { where: hasSteps, select: { id: true } } } },
    },
  },
  quotationLine: { select: { _count: { select: { processes: true } } } },
  salesOrder: { select: { id: true, number: true, orderDate: true, linksInventory: true, customer: { select: { name: true } } } },
  productionOrders: {
    where: { status: { not: "CANCELLED" } },
    select: plannedOutput,
  },
} satisfies Prisma.SalesOrderLineInclude;

type OrderLineRow = Prisma.SalesOrderLineGetPayload<{ include: typeof orderLineInclude }>;

/** 生産の手配をしていない数。完成した分は実際の良品数で、製造中の分は、いままでに出た不良を引いた数で数える */
export function unplannedQuantity(
  line: Pick<OrderLineRow, "quantity" | "shippedQuantity" | "fromStock"> & {
    productionOrders: Pick<OrderLineRow["productionOrders"][number], "status" | "quantity" | "completedQuantity" | "operations">[];
  },
): Decimal {
  if (line.fromStock) return new Decimal(0);
  const produced = sum(
    line.productionOrders.map((order) =>
      order.status === "COMPLETED"
        ? order.completedQuantity
        : toDecimal(order.quantity).sub(sum(order.operations.map((row) => row.defectQuantity))),
    ),
  );
  const covered = Decimal.max(produced, toDecimal(line.shippedQuantity));
  return Decimal.max(toDecimal(line.quantity).sub(covered), 0);
}

/** 確定した受注のうち、まだ出荷していない明細。納期の早い順 */
export async function listOpenOrderLines() {
  const lines = await db.salesOrderLine.findMany({
    where: { salesOrder: { status: "CONFIRMED" } },
    include: orderLineInclude,
    orderBy: [{ dueDate: "asc" }, { salesOrder: { number: "asc" } }, { lineNumber: "asc" }],
  });
  return lines
    .filter((line) => line.shippedQuantity.lt(line.quantity))
    .map((line) => ({ ...line, unplanned: unplannedQuantity(line) }));
}

/** 計画を登録する直前に、受注の行をロックしてから読み込む。編集している計画は除く */
export async function unplannedQuantityOf(tx: DbClient, lineId: string, exceptId?: string) {
  const line = await tx.salesOrderLine.findUniqueOrThrow({
    where: { id: lineId },
    include: { productionOrders: { where: { status: { not: "CANCELLED" }, id: { not: exceptId } }, select: plannedOutput } },
  });
  // 在庫から出荷することにしていた明細も、計画を登録すると、生産する明細に変わる
  return { line, unplanned: unplannedQuantity({ ...line, fromStock: false }) };
}

export async function getOrderLineForPlan(id: string) {
  const line = await db.salesOrderLine.findFirst({
    where: { id, salesOrder: { status: "CONFIRMED" } },
    include: orderLineInclude,
  });
  return line && { ...line, unplanned: unplannedQuantity(line) };
}

/** 同じ製品を前回作ったときの担当。次の計画の初期値にする */
export async function getLastAssignment(tx: DbClient, itemId: string) {
  return tx.productionOrder.findFirst({
    where: { itemId, status: { not: "CANCELLED" } },
    orderBy: { id: "desc" },
    select: {
      departmentId: true,
      manager: { select: { id: true, code: true, name: true, retirementDate: true } },
      operations: { select: { processId: true, assignee: { select: { id: true, retirementDate: true } } } },
    },
  });
}
