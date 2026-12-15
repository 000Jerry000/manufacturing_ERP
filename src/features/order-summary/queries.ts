import "server-only";
import { z } from "zod";
import { getActualCosts, addBreakdowns } from "@/features/costs/queries";
import { totalCost } from "@/features/production/cost";
import { producedOf } from "@/features/sales-orders/progress";
import { Prisma } from "@/generated/prisma/client";
import { businessToday, endOfBusinessDay, fromIsoDate, startOfBusinessDay } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { type Decimal, percentOf, salesAmount, sum, toDecimal } from "@/lib/money";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";

/**
 * 工数と原価の集計。段取り、加工、検査の時間を製品と担当者ごとに分け、受注ごとの原価と利益を求める。
 * 呼び出し側で SUMMARY_PERMISSIONS を確認してから使うこと。原価と利益、労務費には costs.view も必要。
 * 取り消した実績と、作業中の実績は含めない。
 */

export const summarySchema = z.object({ q: listParams.text, from: listParams.date, to: listParams.date });
export type SummaryParams = z.output<typeof summarySchema>;

/** 期間の指定がなければ、2 か月前の 1 日から今日までを集計する */
export function summaryPeriod({ from, to }: Pick<SummaryParams, "from" | "to">, today = businessToday()) {
  const end = to || today;
  return { from: from && from <= end ? from : `${addMonths(end.slice(0, 7), -2)}-01`, to: end };
}

type Filter = { q: string; from: string; to: string };
type Target = "PRODUCT" | "EMPLOYEE";

const JOINS = Prisma.sql`work_logs w
  JOIN production_order_operations o ON o.id = w.operation_id
  JOIN production_orders r ON r.id = o.production_order_id
  JOIN items i ON i.id = r.item_id
  JOIN employees e ON e.id = w.employee_id
  LEFT JOIN sales_order_lines l ON l.id = r.sales_order_line_id
  LEFT JOIN sales_orders h ON h.id = l.sales_order_id
  LEFT JOIN customers c ON c.id = h.customer_id`;

/** LIKE の記号として扱わせない */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

function whereOf({ q, from, to }: Filter) {
  const text = containing(q);
  const halfWidth = containing(q.normalize("NFKC"));
  return Prisma.sql`w.cancelled_at IS NULL AND w.minutes IS NOT NULL
    AND w.work_date BETWEEN ${fromIsoDate(from)}::date AND ${fromIsoDate(to)}::date
    ${
      q
        ? Prisma.sql`AND (r.number ILIKE ${halfWidth} OR h.number ILIKE ${halfWidth} OR i.code ILIKE ${halfWidth}
            OR i.name ILIKE ${text} OR c.name ILIKE ${text} OR e.code ILIKE ${halfWidth} OR e.name ILIKE ${text})`
        : Prisma.empty
    }`;
}

const TARGETS: Record<Target, Prisma.Sql> = {
  PRODUCT: Prisma.sql`i.id, i.code, i.name`,
  EMPLOYEE: Prisma.sql`e.id, e.code, e.name`,
};

const minutesOf = (type: string) =>
  Prisma.sql`COALESCE(SUM(w.minutes) FILTER (WHERE w.work_type::text = ${type}), 0)::int`;

type TimeRow = {
  id: string;
  code: string;
  name: string;
  orders: number;
  setup: number;
  run: number;
  inspection: number;
  rework: number;
  total: number;
  labor: Prisma.Decimal;
};

/** 製品か担当者ごとの、作業の種類別の時間(分)。時間の長い順に返す */
export async function workTimesBy(target: Target, filter: Filter) {
  const rows = await db.$queryRaw<TimeRow[]>`
    SELECT ${TARGETS[target]}, COUNT(DISTINCT r.id)::int AS orders,
      ${minutesOf("SETUP")} AS setup, ${minutesOf("RUN")} AS run,
      ${minutesOf("INSPECTION")} AS inspection, ${minutesOf("REWORK")} AS rework,
      SUM(w.minutes)::int AS total, SUM(w.labor_cost) AS labor
    FROM ${JOINS} WHERE ${whereOf(filter)}
    GROUP BY 1, 2, 3 ORDER BY total DESC, 2`;
  return rows.map(({ labor, ...row }) => ({ ...row, labor: toDecimal(labor) }));
}

export type WorkTimeRow = Awaited<ReturnType<typeof workTimesBy>>[number];

export const addWorkTimes = (rows: WorkTimeRow[]) => {
  const total = (key: "setup" | "run" | "inspection" | "rework" | "total") =>
    rows.reduce((minutes, row) => minutes + row[key], 0);
  return {
    setup: total("setup"),
    run: total("run"),
    inspection: total("inspection"),
    rework: total("rework"),
    total: total("total"),
    labor: sum(rows.map((row) => row.labor)),
  };
};

/** 原価のかかる指示書。途中で中止したものも、使った材料や時間の原価が残るため含める */
const costed = {
  OR: [{ status: { not: "CANCELLED" } }, { startedAt: { not: null } }],
} satisfies Prisma.ProductionOrderWhereInput;

/**
 * 受注ごとの工数、原価、利益。期間内に作業をしたか、完成した受注を、番号の新しい順に返す。
 * 原価と時間は、期間で区切らずに、受注の初めからの合計とする。在庫から出荷する明細は、製造の原価がないため含めない。
 */
export async function summarizeOrders({ q, from, to }: Filter) {
  const halfWidth = { contains: q.normalize("NFKC"), mode: "insensitive" } as const;
  const text = { contains: q, mode: "insensitive" } as const;
  const worked = { cancelledAt: null, workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } };
  const inPeriod: Prisma.ProductionOrderWhereInput = {
    OR: [
      { status: "COMPLETED", completedAt: { gte: startOfBusinessDay(from), lt: endOfBusinessDay(to) } },
      { operations: { some: { workLogs: { some: worked } } } },
    ],
  };
  const orders = await db.salesOrder.findMany({
    where: {
      lines: { some: { productionOrders: { some: inPeriod } } },
      ...(q && {
        OR: [
          { number: halfWidth },
          { customer: { name: text } },
          { lines: { some: { name: text } } },
          { lines: { some: { item: { code: halfWidth } } } },
          { lines: { some: { productionOrders: { some: { number: halfWidth } } } } },
          {
            lines: {
              some: {
                productionOrders: {
                  some: {
                    operations: {
                      some: { workLogs: { some: { ...worked, employee: { OR: [{ code: halfWidth }, { name: text }] } } } },
                    },
                  },
                },
              },
            },
          },
        ],
      }),
    },
    orderBy: { number: "desc" },
    select: {
      id: true,
      number: true,
      subject: true,
      status: true,
      customer: { select: { name: true } },
      lines: {
        where: { fromStock: false },
        select: {
          quantity: true,
          shippedQuantity: true,
          unitPrice: true,
          discountRate: true,
          amount: true,
          productionOrders: { where: costed, select: { id: true, status: true, completedQuantity: true } },
        },
      },
    },
  });
  const idsOf = (order: (typeof orders)[number]) =>
    order.lines.flatMap((line) => line.productionOrders.map((row) => row.id));
  const ids = orders.flatMap(idsOf);
  const [costs, minutes] = await Promise.all([getActualCosts(db, ids), workMinutesOf(ids)]);

  return orders.map((order) => {
    const { lines, ...header } = order;
    // 残りを打ち切って完了した受注では、実際に売った分だけを受注金額とする
    const isClosed = order.status === "COMPLETED";
    const amount = sum(lines.map((line) => (isClosed ? salesAmount(line.shippedQuantity, line) : line.amount)));
    const productions = lines.flatMap((line) => line.productionOrders);
    const isFinished =
      productions.every((row) => row.status === "COMPLETED" || row.status === "CANCELLED") &&
      (isClosed || lines.every((line) => producedOf(line).gte(line.quantity)));
    const cost = addBreakdowns(idsOf(order).map((id) => costs.get(id)!));
    const total = totalCost(cost);
    return {
      ...header,
      amount,
      isFinished,
      minutes: idsOf(order).reduce((value, id) => value + (minutes.get(id) ?? 0), 0),
      ...cost,
      total,
      /** 製造が終わるまでは、原価が出そろわないため求めない */
      profit: isFinished ? amount.sub(total) : null,
    };
  });
}

export type OrderSummaryRow = Awaited<ReturnType<typeof summarizeOrders>>[number];

async function workMinutesOf(ids: string[]) {
  const rows = await db.$queryRaw<{ id: string; minutes: number }[]>`
    SELECT o.production_order_id AS id, SUM(w.minutes)::int AS minutes FROM work_logs w
    JOIN production_order_operations o ON o.id = w.operation_id
    WHERE w.cancelled_at IS NULL AND w.minutes IS NOT NULL AND o.production_order_id = ANY(${ids}::uuid[])
    GROUP BY 1`;
  return new Map(rows.map((row) => [row.id, row.minutes]));
}

/** 社内加工費。労務費に、設備などの経費を加えた額 */
export const internalCostOf = (row: { labor: Decimal; overhead: Decimal }) => row.labor.add(row.overhead);

export function addOrderSummaries(rows: OrderSummaryRow[]) {
  const total = (value: (row: OrderSummaryRow) => Decimal) => sum(rows.map(value));
  const finished = rows.filter((row) => row.profit);
  const sales = sum(finished.map((row) => row.amount));
  const profit = sum(finished.map((row) => row.profit!));
  return {
    amount: total((row) => row.amount),
    minutes: rows.reduce((value, row) => value + row.minutes, 0),
    material: total((row) => row.material),
    internal: total(internalCostOf),
    outsourcing: total((row) => row.outsourcing),
    total: total((row) => row.total),
    /** 製造の終わった受注の合計 */
    finished: finished.length,
    profit,
    rate: percentOf(profit, sales),
  };
}
