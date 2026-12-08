import "server-only";
import type { PriorSaleListParams } from "@/features/prior-sales/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { type DbClient, db } from "@/server/db";

export type PriorSaleRow = Awaited<ReturnType<typeof listPriorSales>>["rows"][number];

function whereOf({ year }: PriorSaleListParams): Prisma.PriorSaleWhereInput {
  if (year === "ALL") return {};
  return { month: { gte: fromIsoDate(`${year}-01-01`), lte: fromIsoDate(`${year}-12-31`) } };
}

const orderOf = ({ sort, dir }: PriorSaleListParams) => [{ [sort]: dir }, { month: "desc" as const }];

export async function listPriorSales(params: PriorSaleListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.priorSale.count({ where }),
    db.priorSale.findMany({ where, orderBy: orderOf(params), skip: (params.page - 1) * params.size, take: params.size }),
  ]);
  return { total, rows };
}

export const listPriorSalesForExport = (params: PriorSaleListParams) =>
  db.priorSale.findMany({ where: whereOf(params), orderBy: orderOf(params) });

export async function listPriorSaleYears(): Promise<string[]> {
  const rows = await db.$queryRaw<{ year: string }[]>`
    SELECT DISTINCT to_char(month, 'YYYY') AS year FROM prior_sales ORDER BY 1 DESC`;
  return rows.map((row) => row.year);
}

/** 登録できる最後の月。このシステムで最初に売上を計上した月までは、それより前の売上が残っていることがある */
export async function lastPriorMonth(tx: DbClient, today = businessToday()): Promise<string> {
  const first = await tx.sale.findFirst({ orderBy: { salesDate: "asc" }, select: { salesDate: true } });
  return (first ? toIsoDate(first.salesDate) : today).slice(0, 7);
}
