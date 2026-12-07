import "server-only";
import type { StocktakeListParams } from "@/features/stocktakes/schema";
import type { Prisma } from "@/generated/prisma/client";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で stocktakes.view を確認してから使うこと。金額は canViewStockCost で出し分ける */

export const stocktakeInclude = {
  warehouse: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: [{ item: { type: "desc" } }, { item: { code: "asc" } }],
    include: {
      item: { include: { stock: { select: { averageCost: true } } } },
      countedBy: { select: { name: true } },
      movement: { select: { amount: true } },
    },
  },
} satisfies Prisma.StocktakeInclude;

export type StocktakeDetail = Prisma.StocktakeGetPayload<{ include: typeof stocktakeInclude }>;
export type StocktakeLineDetail = StocktakeDetail["lines"][number];

/** 実棚数と帳簿の差。まだ数えていなければ null */
export const differenceOf = (line: { bookQuantity: DecimalInput; countedQuantity: DecimalInput | null }): Decimal | null =>
  line.countedQuantity === null ? null : toDecimal(line.countedQuantity).sub(toDecimal(line.bookQuantity));

/** 差異の金額。確定したあとは入出庫に記録した金額、その前は現在の評価単価による見込み */
export function differenceAmount(line: StocktakeLineDetail): Decimal {
  if (line.movement) return toDecimal(line.movement.amount).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const average = toDecimal(line.item.stock?.averageCost ?? 0);
  const unitCost = average.isZero() ? toDecimal(line.item.standardCost) : average;
  return (differenceOf(line) ?? new Decimal(0)).mul(unitCost).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

/** 品目の数、数え終わった数、差異がある数 */
export function progressOf(lines: Parameters<typeof differenceOf>[0][]) {
  const differences = lines.map(differenceOf);
  return {
    total: lines.length,
    counted: differences.filter((value) => value !== null).length,
    different: differences.filter((value) => value !== null && !value.isZero()).length,
  };
}

function whereOf({ q, status, from, to }: StocktakeListParams): Prisma.StocktakeWhereInput {
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { warehouse: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(status !== "ALL" && { status }),
    countDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: StocktakeListParams): Prisma.StocktakeOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listStocktakes(params: StocktakeListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.stocktake.count({ where }),
    db.stocktake.findMany({
      where,
      include: {
        warehouse: { select: { name: true } },
        createdBy: { select: { name: true } },
        lines: { select: { bookQuantity: true, countedQuantity: true } },
      },
      orderBy: orderOf(params),
      ...pageOf(params),
    }),
  ]);
  return { total, rows };
}

/** 出力は品目ごとの行にする */
export async function listStocktakeLinesForExport(params: StocktakeListParams) {
  const rows = await db.stocktake.findMany({
    where: whereOf(params),
    include: stocktakeInclude,
    orderBy: orderOf(params),
  });
  return rows.flatMap((stocktake) => stocktake.lines.map((line) => ({ stocktake, line })));
}

export type StocktakeLineRow = Awaited<ReturnType<typeof listStocktakeLinesForExport>>[number];

export async function getStocktake(id: string) {
  return db.stocktake.findUnique({ where: { id }, include: stocktakeInclude });
}
