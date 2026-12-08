import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { getStandardRates } from "@/features/cost-rates/queries";
import { operationCost, plannedMinutesOf, roundYen } from "@/features/production/cost";
import { scheduleForward, stepDays } from "@/features/production/schedule";
import type { RoutingCalculationParams, RoutingListParams } from "@/features/routings/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/format";
import { sum } from "@/lib/money";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で products.view を確認し、原価は features/items/access.ts に従って表示すること */

const stepsInclude = {
  steps: { orderBy: { sequence: "asc" }, include: { process: true } },
} satisfies Prisma.RoutingInclude;

const listInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, isActive: true } },
  category: { select: { name: true } },
  routings: { where: { isCurrent: true }, include: stepsInclude },
} satisfies Prisma.ProductInclude;

function whereOf({ q, category, process, status }: RoutingListParams): Prisma.ProductWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { drawingNumber: { contains: halfWidth, mode: "insensitive" } },
      ],
    }),
    ...(category !== "ALL" && { category: { code: category } }),
    ...(status !== "all" && { item: { isActive: true } }),
    AND: [
      process !== "ALL" ? { routings: { some: { isCurrent: true, steps: { some: { processId: process } } } } } : {},
      status === "NONE" ? { routings: { none: { isCurrent: true, steps: { some: {} } } } } : {},
    ],
  };
}

type ProductWithRouting = Prisma.ProductGetPayload<{ include: typeof listInclude }>;

const summarize = ({ routings, ...product }: ProductWithRouting) => {
  const routing = routings[0] ?? null;
  const steps = routing?.steps ?? [];
  return {
    ...product,
    routing,
    steps,
    setupMinutes: sum(steps.map((step) => step.setupMinutes)),
    runMinutes: sum(steps.map((step) => step.runMinutes)),
  };
};

export type RoutingListRow = ReturnType<typeof summarize>;

const orderOf = ({ sort, dir }: RoutingListParams): Prisma.ProductOrderByWithRelationInput[] => [
  { item: { [sort]: dir } },
  { itemId: "asc" },
];

export async function listRoutings(params: RoutingListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows: rows.map(summarize) };
}

export async function listRoutingsForExport(params: RoutingListParams) {
  const rows = await db.product.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
  return rows.map(summarize);
}

/** 製品の工程順序の、すべての版。新しい順 */
export async function listRoutingVersions(productId: string) {
  return db.routing.findMany({
    where: { productId },
    include: {
      createdBy: { select: { name: true } },
      _count: { select: { steps: true, productionOrders: true } },
    },
    orderBy: { revision: "desc" },
  });
}

/** 製造数に対する、工程ごとの時間・日数・日程。生産計画と同じ計算をする */
export async function calculateRouting(productId: string, { quantity, date, version }: RoutingCalculationParams) {
  const versions = await listRoutingVersions(productId);
  const chosen = versions.find((row) => row.revision === version) ?? versions.find((row) => row.isCurrent);
  const startDate = date || businessToday();
  if (!chosen) return { versions, startDate, routing: null, rows: [] };
  const steps = await db.routingStep.findMany({
    where: { routingId: chosen.id },
    include: { process: true },
    orderBy: { sequence: "asc" },
  });
  const minutes = steps.map((step) => plannedMinutesOf(step, quantity));
  const days = steps.map((step, index) =>
    stepDays({ ...step.process, outsourceDays: step.outsourceDays, plannedMinutes: minutes[index]!.toNumber() }),
  );
  const schedule = scheduleForward(days, startDate, await loadCalendar(db));
  const { rates } = await getStandardRates(
    db,
    startDate,
    steps.map((step) => step.processId),
  );
  const rows = steps.map((step, index) => {
    const cost = operationCost(
      { ...step.process, ...rates.get(step.processId)!, outsourceUnitPrice: step.outsourceUnitPrice },
      minutes[index]!,
      quantity,
    );
    return {
      ...step,
      ...schedule[index]!,
      plannedMinutes: minutes[index]!,
      cost: roundYen(sum([cost.labor, cost.overhead, cost.outsourcing])),
    };
  });
  return { versions, startDate, routing: chosen, rows };
}

export type RoutingCalculationRow = Awaited<ReturnType<typeof calculateRouting>>["rows"][number];
