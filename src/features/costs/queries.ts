import "server-only";
import type { CostListParams } from "@/features/costs/schema";
import { type CostBreakdown, roundYen, totalCost } from "@/features/production/cost";
import { productionOrderInclude } from "@/features/production/queries";
import type { Prisma } from "@/generated/prisma/client";
import { endOfBusinessDay, startOfBusinessDay } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で costs.view を確認してから使うこと */

type CostRow = {
  id: string;
  material: Prisma.Decimal;
  labor: Prisma.Decimal;
  overhead: Prisma.Decimal;
  outsourcing: Prisma.Decimal;
};

/**
 * 製造指示ごとの実際原価を、伝票から集計する。
 *
 * - 材料費: 出庫した部材の金額(戻した分を引く)
 * - 労務費と経費: 作業実績の時間 × 登録時の時間単価
 * - 外注費: 外注工程の入荷金額(税抜)
 */
export async function calculateActualCosts(
  tx: Prisma.TransactionClient,
  ids: string[],
): Promise<Map<string, CostBreakdown>> {
  const rows = await tx.$queryRaw<CostRow[]>`
    SELECT o.id,
      COALESCE((
        SELECT -SUM(m.amount) FROM stock_movements m
        WHERE m.production_order_id = o.id AND m.type IN ('ISSUE', 'RETURN')
      ), 0) AS material,
      COALESCE(w.labor, 0) AS labor,
      COALESCE(w.overhead, 0) AS overhead,
      COALESCE((
        SELECT SUM(rl.amount) FROM goods_receipt_lines rl
        JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
        JOIN purchase_order_lines pl ON pl.id = rl.purchase_order_line_id
        JOIN production_order_operations op ON op.id = pl.operation_id
        WHERE op.production_order_id = o.id
      ), 0) AS outsourcing
    FROM production_orders o
    LEFT JOIN LATERAL (
      SELECT SUM(l.labor_cost) AS labor, SUM(l.overhead_cost) AS overhead
      FROM work_logs l
      JOIN production_order_operations op ON op.id = l.operation_id
      WHERE op.production_order_id = o.id AND l.cancelled_at IS NULL
    ) w ON true
    WHERE o.id = ANY(${ids}::uuid[])`;
  return new Map(
    rows.map((row) => [
      row.id,
      {
        material: roundYen(toDecimal(row.material)),
        labor: roundYen(toDecimal(row.labor)),
        overhead: roundYen(toDecimal(row.overhead)),
        outsourcing: roundYen(toDecimal(row.outsourcing)),
      },
    ]),
  );
}

/** 実際原価。完成か中止で確定したものは確定した値を、製造中のものは現在までの集計を返す */
export async function getActualCosts(
  tx: Prisma.TransactionClient,
  ids: string[],
): Promise<Map<string, CostBreakdown>> {
  const confirmed = await tx.productionCost.findMany({
    where: { productionOrderId: { in: ids }, cancelledAt: null },
  });
  const costs = new Map(
    confirmed.map((row) => [
      row.productionOrderId,
      {
        material: toDecimal(row.materialCost),
        labor: toDecimal(row.laborCost),
        overhead: toDecimal(row.overheadCost),
        outsourcing: toDecimal(row.outsourcingCost),
      },
    ]),
  );
  const open = ids.filter((id) => !costs.has(id));
  if (open.length === 0) return costs;
  return new Map([...costs, ...(await calculateActualCosts(tx, open))]);
}

type PlannedCosts = {
  plannedMaterialCost: Prisma.Decimal;
  plannedLaborCost: Prisma.Decimal;
  plannedOverheadCost: Prisma.Decimal;
  plannedOutsourcingCost: Prisma.Decimal;
};

export const plannedCostOf = (order: PlannedCosts): CostBreakdown => ({
  material: toDecimal(order.plannedMaterialCost),
  labor: toDecimal(order.plannedLaborCost),
  overhead: toDecimal(order.plannedOverheadCost),
  outsourcing: toDecimal(order.plannedOutsourcingCost),
});

/** 差異率。見込みが 0 の場合は求められない */
export const varianceRate = (planned: Decimal, actual: Decimal) =>
  planned.isZero() ? "–" : `${actual.sub(planned).mul(100).div(planned).toDecimalPlaces(1).toFixed(1)}%`;

const confirmedCost = { where: { cancelledAt: null }, select: { standardCost: true } };

/** 比べる標準原価。確定したあとでマスタを変えても、確定したときの値を使う */
const standardCostOf = (order: {
  item: { standardCost: Prisma.Decimal };
  costs: { standardCost: Prisma.Decimal }[];
}) => order.costs[0]?.standardCost ?? order.item.standardCost;

const listInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, standardCost: true } },
  salesOrderLine: {
    select: {
      unitPrice: true,
      discountRate: true,
      salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } },
    },
  },
  costs: confirmedCost,
} satisfies Prisma.ProductionOrderInclude;

/** 製造を始めたもの。中止した製造も、かかった原価が残るため含める */
const STATUS_FILTERS = {
  COMPLETED: { status: "COMPLETED" },
  WIP: { status: { in: ["IN_PROGRESS", "INSPECTION"] } },
  ABORTED: { status: "CANCELLED", startedAt: { not: null } },
  ALL: { startedAt: { not: null } },
} satisfies Record<CostListParams["status"], Prisma.ProductionOrderWhereInput>;

function whereOf({ q, status, from, to }: CostListParams): Prisma.ProductionOrderWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...STATUS_FILTERS[status],
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { salesOrderLine: { salesOrder: { customer: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    }),
    ...((from || to) && {
      completedAt: { ...(from && { gte: startOfBusinessDay(from) }), ...(to && { lt: endOfBusinessDay(to) }) },
    }),
  };
}

const orderOf = ({ sort, dir }: CostListParams): Prisma.ProductionOrderOrderByWithRelationInput[] => [
  sort === "completedAt" ? { completedAt: { sort: dir, nulls: "last" } } : { number: dir },
  { number: "desc" },
];

async function withCosts(where: Prisma.ProductionOrderWhereInput, args: Prisma.ProductionOrderFindManyArgs) {
  const rows = await db.productionOrder.findMany({ ...args, where, include: listInclude });
  const actuals = await getActualCosts(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const planned = plannedCostOf(row);
    const actual = actuals.get(row.id)!;
    const total = totalCost(actual);
    return {
      ...row,
      planned,
      actual,
      plannedTotal: totalCost(planned),
      actualTotal: total,
      standardCost: standardCostOf(row),
      /** 完成品 1 単位あたりの実際原価 */
      unitCost: row.completedQuantity.gt(0)
        ? total.div(toDecimal(row.completedQuantity)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        : null,
    };
  });
}

export type CostListRow = Awaited<ReturnType<typeof withCosts>>[number];

export async function listCosts(params: CostListParams) {
  const where = whereOf(params);
  const total = await db.productionOrder.count({ where });
  const rows = await withCosts(where, { orderBy: orderOf(params), ...pageOf(params) });
  return { total, rows };
}

/** 検索条件に一致する全件の合計 */
export async function summarizeCosts(params: CostListParams) {
  const rows = await withCosts(whereOf(params), {});
  return { planned: sum(rows.map((row) => row.plannedTotal)), actual: sum(rows.map((row) => row.actualTotal)) };
}

export async function listCostsForExport(params: CostListParams) {
  return withCosts(whereOf(params), { orderBy: orderOf(params) });
}

/** 1 件の製造指示について、費目・工程・部材ごとに見込みと実績を比べる */
export async function getCostDetail(id: string) {
  const order = await db.productionOrder.findFirst({
    where: { id, startedAt: { not: null } },
    include: {
      ...productionOrderInclude,
      costs: confirmedCost,
      salesOrderLine: {
        include: { salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } } },
      },
    },
  });
  if (!order) return null;
  const actual = (await getActualCosts(db, [id])).get(id)!;
  const operations = await db.$queryRaw<{ id: string; minutes: number; amount: Prisma.Decimal; outsourcing: Prisma.Decimal }[]>`
    SELECT op.id,
      COALESCE((SELECT SUM(l.minutes) FROM work_logs l WHERE l.operation_id = op.id AND l.cancelled_at IS NULL), 0)::int AS minutes,
      COALESCE((SELECT SUM(l.labor_cost + l.overhead_cost) FROM work_logs l WHERE l.operation_id = op.id AND l.cancelled_at IS NULL), 0) AS amount,
      COALESCE((
        SELECT SUM(rl.amount) FROM goods_receipt_lines rl
        JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
        JOIN purchase_order_lines pl ON pl.id = rl.purchase_order_line_id
        WHERE pl.operation_id = op.id
      ), 0) AS outsourcing
    FROM production_order_operations op WHERE op.production_order_id = ${id}::uuid`;
  const materials = await db.stockMovement.groupBy({
    by: ["itemId"],
    where: { productionOrderId: id, type: { in: ["ISSUE", "RETURN"] } },
    _sum: { amount: true },
  });
  const planned = plannedCostOf(order);
  return {
    order,
    planned,
    actual,
    plannedTotal: totalCost(planned),
    actualTotal: totalCost(actual),
    standardCost: standardCostOf(order),
    operations: order.operations.map((operation) => {
      const row = operations.find((item) => item.id === operation.id)!;
      return {
        operation,
        minutes: row.minutes,
        amount: roundYen(toDecimal(row.amount).add(toDecimal(row.outsourcing))),
      };
    }),
    materials: order.materials.map((material) => ({
      material,
      amount: roundYen(toDecimal(materials.find((row) => row.itemId === material.itemId)?._sum.amount ?? 0).neg()),
    })),
  };
}
