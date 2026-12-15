import "server-only";
import type { CostHistoryParams, CostListParams, ProductCostParams } from "@/features/costs/schema";
import { type CostBreakdown, roundYen, totalCost } from "@/features/production/cost";
import { productionOrderInclude } from "@/features/production/queries";
import type { Prisma } from "@/generated/prisma/client";
import { endOfBusinessDay, startOfBusinessDay } from "@/lib/format";
import { Decimal, lineAmount, marginOf, percentOf, salesAmount, sum, toDecimal } from "@/lib/money";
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
 * 指示書ごとの実際原価を、伝票から集計する。
 *
 * - 材料費: 出庫した部材の金額(戻した分を引く)。在庫と連動しない指示書では、その指示書のために発注した材料の
 *   金額(入荷を終えた発注は、受け入れた金額から返品を引く)とし、発注がなければ見込みの材料費とする
 * - 労務費: 作業実績の時間 × 作業日の時間単価(時間外は割増を加える)
 * - 経費(製造間接費): 作業日か出庫日(在庫と連動しなければ開始予定日)に適用していた配賦方法で計算する
 * - 外注費: 外注工程の入荷金額(税抜)
 */
export async function calculateActualCosts(
  tx: Prisma.TransactionClient,
  ids: string[],
): Promise<Map<string, CostBreakdown>> {
  const rows = await tx.$queryRaw<CostRow[]>`
    SELECT o.id,
      COALESCE(u.material, (
        SELECT -SUM(m.amount) FROM stock_movements m
        WHERE m.production_order_id = o.id AND m.type IN ('ISSUE', 'RETURN')
      ), 0) AS material,
      COALESCE(w.labor, 0) AS labor,
      COALESCE(w.overhead, 0) + COALESCE((
        SELECT -SUM(m.amount * p.overhead_rate / 100) FROM stock_movements m
        CROSS JOIN LATERAL (
          SELECT overhead_method, overhead_rate FROM cost_policies
          WHERE effective_from <= m.moved_on ORDER BY effective_from DESC LIMIT 1
        ) p
        WHERE m.production_order_id = o.id AND m.type IN ('ISSUE', 'RETURN') AND p.overhead_method = 'MATERIAL_COST'
      ), 0) + COALESCE((
        SELECT u.material * p.overhead_rate / 100 FROM (
          SELECT overhead_method, overhead_rate FROM cost_policies
          WHERE effective_from <= o.planned_start ORDER BY effective_from DESC LIMIT 1
        ) p
        WHERE p.overhead_method = 'MATERIAL_COST'
      ), 0) AS overhead,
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
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(CASE WHEN po.status = 'ORDERED' THEN pl.amount ELSE (
        SELECT COALESCE(SUM(rl.amount - COALESCE((
          SELECT SUM(tl.amount) FROM purchase_return_lines tl
          JOIN purchase_returns t ON t.id = tl.purchase_return_id AND t.cancelled_at IS NULL
          WHERE tl.goods_receipt_line_id = rl.id
        ), 0)), 0)
        FROM goods_receipt_lines rl
        JOIN goods_receipts r ON r.id = rl.goods_receipt_id AND r.cancelled_at IS NULL
        WHERE rl.purchase_order_line_id = pl.id
      ) END), o.planned_material_cost) AS material
      FROM purchase_orders po
      JOIN purchase_order_lines pl ON pl.purchase_order_id = po.id
      WHERE po.production_order_id = o.id AND po.type = 'MATERIAL' AND po.status IN ('ORDERED', 'COMPLETED')
    ) u ON NOT o.links_inventory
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

/**
 * 完成した数量の販売金額(税抜)。受注のための製造は受注の単価で計算する。
 * 在庫のための製造は売る相手が決まっていないため、標準販売単価による見積りとする。単価がなければ求めない。
 */
export function salesValueOf(order: {
  completedQuantity: Prisma.Decimal;
  salesOrderLine: { unitPrice: Prisma.Decimal; discountRate: Prisma.Decimal } | null;
  item: { product: { standardPrice: Prisma.Decimal } | null };
}): { amount: Decimal; isEstimate: boolean } | null {
  const { completedQuantity, salesOrderLine, item } = order;
  if (completedQuantity.lte(0)) return null;
  if (salesOrderLine) return { amount: salesAmount(completedQuantity, salesOrderLine), isEstimate: false };
  const price = item.product?.standardPrice;
  return price && price.gt(0) ? { amount: lineAmount(completedQuantity, price), isEstimate: true } : null;
}

const unitCostOf = (total: Decimal, quantity: Prisma.Decimal | Decimal) =>
  toDecimal(quantity).gt(0) ? total.div(toDecimal(quantity)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : null;

const productPrice = { product: { select: { standardPrice: true } } } as const;

const listInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, standardCost: true, ...productPrice } },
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

function whereOf({ q, status, from, to }: Pick<CostListParams, "q" | "status" | "from" | "to">): Prisma.ProductionOrderWhereInput {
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

async function withCosts(where: Prisma.ProductionOrderWhereInput) {
  const rows = await db.productionOrder.findMany({
    where,
    include: listInclude,
    orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { number: "desc" }],
  });
  const actuals = await getActualCosts(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const planned = plannedCostOf(row);
    const actual = actuals.get(row.id)!;
    const total = totalCost(actual);
    const plannedTotal = totalCost(planned);
    const sales = salesValueOf(row);
    return {
      ...row,
      planned,
      actual,
      plannedTotal,
      actualTotal: total,
      variance: total.sub(plannedTotal),
      standardCost: standardCostOf(row),
      /** 完成品 1 単位あたりの、見込みと実際の原価 */
      plannedUnitCost: unitCostOf(plannedTotal, row.quantity),
      unitCost: unitCostOf(total, row.completedQuantity),
      sales,
      // 製造中は原価が出そろっていないため、粗利を示さない
      profit: sales && row.status === "COMPLETED" ? sales.amount.sub(total) : null,
    };
  });
}

export type CostListRow = Awaited<ReturnType<typeof withCosts>>[number];

/** 値のない行は、並びの向きにかかわらず最後に置く */
function sortBy<Row>(rows: Row[], dir: "asc" | "desc", valueOf: (row: Row) => Decimal | null): Row[] {
  const direction = dir === "asc" ? 1 : -1;
  return rows.toSorted((a, b) => {
    const [left, right] = [valueOf(a), valueOf(b)];
    if (!left || !right) return left ? -1 : right ? 1 : 0;
    return direction * left.comparedTo(right);
  });
}

const marginRateOf = (row: CostListRow) => row.profit && percentOf(row.profit, row.sales!.amount);

const COST_SORTS = {
  actualTotal: (row) => row.actualTotal,
  variance: (row) => row.variance,
  unitCost: (row) => row.unitCost,
  profit: (row) => row.profit,
  margin: marginRateOf,
} satisfies Record<string, (row: CostListRow) => Decimal | null>;

/** 原価は伝票から集計するため、すべて読み込んでから並べ替える */
export async function listCostsForExport(params: CostListParams) {
  const { sort, dir } = params;
  const rows = await withCosts(whereOf(params));
  if (sort === "number" || sort === "completedAt") {
    const direction = dir === "asc" ? 1 : -1;
    const keyOf = (row: CostListRow) => (sort === "number" ? row.number : (row.completedAt?.toISOString() ?? ""));
    return rows.toSorted((a, b) => {
      const [left, right] = [keyOf(a), keyOf(b)];
      if (!left || !right) return left ? -1 : right ? 1 : 0;
      return left < right ? -direction : left > right ? direction : 0;
    });
  }
  return sortBy(rows, dir, COST_SORTS[sort]);
}

/** 粗利を求められる製造だけで、販売金額と粗利を合計する */
export const profitTotals = (rows: CostListRow[]) => {
  const sold = rows.filter((row) => row.profit);
  return {
    sales: sum(sold.map((row) => row.sales!.amount)),
    profit: sum(sold.map((row) => row.profit!)),
    hasEstimate: sold.some((row) => row.sales!.isEstimate),
  };
};

export async function listCosts(params: CostListParams) {
  const rows = await listCostsForExport(params);
  return {
    total: rows.length,
    rows: rows.slice((params.page - 1) * params.size, params.page * params.size),
    /** 検索条件に一致する全件の合計 */
    summary: {
      planned: sum(rows.map((row) => row.plannedTotal)),
      actual: sum(rows.map((row) => row.actualTotal)),
      ...profitTotals(rows),
    },
  };
}

// ---- 製品ごとの原価 ----------------------------------------

const ELEMENTS = ["material", "labor", "overhead", "outsourcing"] as const;

export const addBreakdowns = (rows: CostBreakdown[]): CostBreakdown =>
  Object.fromEntries(ELEMENTS.map((key) => [key, sum(rows.map((row) => row[key]))])) as CostBreakdown;

/** 完成した製造をまとめる。途中で中止した製造は、完成品の原価に含めない */
function summarizeProduct(orders: CostListRow[]) {
  const quantity = sum(orders.map((row) => row.completedQuantity));
  const actual = addBreakdowns(orders.map((row) => row.actual));
  const planned = addBreakdowns(orders.map((row) => row.planned));
  const actualTotal = totalCost(actual);
  const plannedTotal = totalCost(planned);
  const unitCosts = orders.flatMap((row) => row.unitCost ?? []);
  const [latest] = orders;
  return {
    item: latest!.item,
    orders: orders.length,
    quantity,
    planned,
    actual,
    plannedTotal,
    actualTotal,
    variance: actualTotal.sub(plannedTotal),
    /** 完成数で加重した平均 */
    unitCost: unitCostOf(actualTotal, quantity),
    plannedUnitCost: unitCostOf(plannedTotal, sum(orders.map((row) => row.quantity))),
    minUnitCost: unitCosts.length > 0 ? Decimal.min(...unitCosts) : null,
    maxUnitCost: unitCosts.length > 0 ? Decimal.max(...unitCosts) : null,
    latestUnitCost: latest!.unitCost,
    ...profitTotals(orders),
  };
}

export type ProductCostRow = ReturnType<typeof summarizeProduct>;

const completedIn = ({ from, to }: { from: string; to: string }): Prisma.ProductionOrderWhereInput =>
  whereOf({ q: "", status: "COMPLETED", from, to });

const PRODUCT_SORTS = {
  quantity: (row) => row.quantity,
  unitCost: (row) => row.unitCost,
  actualTotal: (row) => row.actualTotal,
  variance: (row) => row.variance,
  profit: (row) => (row.sales.isZero() ? null : row.profit),
  margin: (row) => percentOf(row.profit, row.sales),
} satisfies Record<string, (row: ProductCostRow) => Decimal | null>;

export async function listProductCosts({ q, from, to, sort, dir }: ProductCostParams) {
  const rows = await withCosts({
    ...completedIn({ from, to }),
    ...(q && {
      item: {
        OR: [
          { code: { contains: q.normalize("NFKC"), mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
        ],
      },
    }),
  });
  const products = [...Map.groupBy(rows, (row) => row.itemId).values()].map(summarizeProduct);
  const byCode = products.toSorted((a, b) => (a.item.code < b.item.code ? -1 : 1));
  return sort === "code" ? (dir === "asc" ? byCode : byCode.toReversed()) : sortBy(byCode, dir, PRODUCT_SORTS[sort]);
}

/** 期間内に完成した製造の原価。分析で使う */
export const listCompletedCosts = (dates: { from: string; to: string }) => withCosts(completedIn(dates));

/** 1 つの製品の、製造ごとの原価の推移。完成の新しい順に返す */
export async function getProductCost(itemId: string) {
  const orders = await withCosts({ ...completedIn({ from: "", to: "" }), itemId });
  return orders.length > 0 ? { ...summarizeProduct(orders), history: orders } : null;
}

// ---- 確定した原価の記録 ------------------------------------

const historyInclude = {
  confirmedBy: { select: { name: true } },
  productionOrder: {
    select: {
      id: true,
      number: true,
      status: true,
      item: { select: { id: true, code: true, name: true, unit: true } },
    },
  },
} satisfies Prisma.ProductionCostInclude;

export type CostHistoryRow = Prisma.ProductionCostGetPayload<{ include: typeof historyInclude }>;

const historyWhere = ({ q, state, from, to }: CostHistoryParams): Prisma.ProductionCostWhereInput => ({
  ...(state === "VALID" && { cancelledAt: null }),
  ...(state === "CANCELLED" && { cancelledAt: { not: null } }),
  ...(q && {
    productionOrder: {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { item: { code: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
      ],
    },
  }),
  ...((from || to) && {
    confirmedAt: { ...(from && { gte: startOfBusinessDay(from) }), ...(to && { lt: endOfBusinessDay(to) }) },
  }),
});

const historyOrder = ({ sort, dir }: CostHistoryParams): Prisma.ProductionCostOrderByWithRelationInput[] => [
  sort === "number" ? { productionOrder: { number: dir } } : { [sort]: dir },
  { id: "desc" },
];

export async function listCostHistory(params: CostHistoryParams) {
  const where = historyWhere(params);
  const [total, rows] = await Promise.all([
    db.productionCost.count({ where }),
    db.productionCost.findMany({ where, include: historyInclude, orderBy: historyOrder(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export const listCostHistoryForExport = (params: CostHistoryParams) =>
  db.productionCost.findMany({ where: historyWhere(params), include: historyInclude, orderBy: historyOrder(params) });

/** 確定した記録の、完成品 1 単位あたりの原価 */
export const confirmedUnitCost = (row: { totalCost: Prisma.Decimal; completedQuantity: Prisma.Decimal }) =>
  unitCostOf(toDecimal(row.totalCost), row.completedQuantity);

/** 1 件の指示書について、費目・工程・部材ごとに見込みと実績を比べる */
export async function getCostDetail(id: string) {
  const order = await db.productionOrder.findFirst({
    where: { id, startedAt: { not: null } },
    include: {
      ...productionOrderInclude,
      item: { include: productPrice },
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
  const actualTotal = totalCost(actual);
  const sales = salesValueOf(order);
  return {
    order,
    planned,
    actual,
    plannedTotal: totalCost(planned),
    actualTotal,
    unitCost: unitCostOf(actualTotal, order.completedQuantity),
    sales,
    margin: sales && marginOf(sales.amount, actualTotal),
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
