import "server-only";
import type { ProductListParams } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/format";
import { type DbClient, db } from "@/server/db";

/** 呼び出し側で products.view を確認し、価格は features/items/access.ts に従って表示すること */

export const productInclude = {
  item: true,
  category: { select: { id: true, code: true, name: true } },
  customer: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ProductInclude;

export type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

export const bomLineInclude = {
  component: {
    select: {
      id: true,
      type: true,
      code: true,
      name: true,
      unit: true,
      standardCost: true,
      isActive: true,
    },
  },
} satisfies Prisma.BomLineInclude;

export type BomLineRow = Prisma.BomLineGetPayload<{ include: typeof bomLineInclude }>;

const routingStepInclude = { process: true } satisfies Prisma.RoutingStepInclude;
export type RoutingStepRow = Prisma.RoutingStepGetPayload<{ include: typeof routingStepInclude }>;

function whereOf({ q, category, status }: ProductListParams): Prisma.ProductWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { drawingNumber: { contains: halfWidth, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(category !== "ALL" && { category: { code: category } }),
    ...(status !== "all" && { item: { isActive: status === "active" } }),
  };
}

const orderOf = ({ sort, dir }: ProductListParams): Prisma.ProductOrderByWithRelationInput[] => [
  { item: { [sort]: dir } },
  { itemId: "asc" },
];

export async function listProducts(params: ProductListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      include: productInclude,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listProductsForExport(params: ProductListParams) {
  return db.product.findMany({
    where: whereOf(params),
    include: productInclude,
    orderBy: orderOf(params),
  });
}

export async function getProduct(id: string) {
  return db.product.findUnique({ where: { itemId: id }, include: productInclude });
}

export const bomInclude = {
  lines: { orderBy: { lineNumber: "asc" }, include: bomLineInclude },
} satisfies Prisma.BomInclude;

export type BomRow = Prisma.BomGetPayload<{ include: typeof bomInclude }>;

export async function getBom(id: string): Promise<BomRow> {
  return db.bom.findUniqueOrThrow({ where: { id }, include: bomInclude });
}

/** 製品ごとに、その日に使う部品構成の版を 1 つずつ返す。構成を登録していない製品は含まない */
export async function listBomsOn(tx: DbClient, isoDate: string, productIds?: string[]): Promise<BomRow[]> {
  const ids = productIds ?? null;
  const effective = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON (product_id) id FROM boms
    WHERE effective_from <= ${isoDate}::date AND (${ids}::uuid[] IS NULL OR product_id = ANY(${ids}::uuid[]))
    ORDER BY product_id, effective_from DESC, revision DESC`;
  return tx.bom.findMany({ where: { id: { in: effective.map((row) => row.id) } }, include: bomInclude });
}

/** その日に使う部品構成。構成を登録していないか、適用が始まっていなければ null */
export async function getBomOn(tx: DbClient, productId: string, isoDate: string): Promise<BomRow | null> {
  return (await listBomsOn(tx, isoDate, [productId]))[0] ?? null;
}

export async function listBomLines(productId: string, isoDate = businessToday()): Promise<BomLineRow[]> {
  return (await getBomOn(db, productId, isoDate))?.lines ?? [];
}

/** 使用中の工程順序。工程を登録していない製品では null */
export async function getCurrentRouting(tx: DbClient, productId: string) {
  return tx.routing.findFirst({
    where: { productId, isCurrent: true },
    include: { steps: { orderBy: { sequence: "asc" }, include: routingStepInclude } },
  });
}

export async function listRoutingSteps(productId: string): Promise<RoutingStepRow[]> {
  return (await getCurrentRouting(db, productId))?.steps ?? [];
}

/** この品目を、いま使っている構成に含む製品(逆展開) */
export async function listWhereUsed(itemId: string) {
  const lines = await db.bomLine.findMany({
    where: { componentItemId: itemId },
    orderBy: { bom: { product: { item: { code: "asc" } } } },
    select: {
      bomId: true,
      quantity: true,
      productId: true,
      bom: {
        select: {
          product: { select: { itemId: true, item: { select: { code: true, name: true, isActive: true } } } },
        },
      },
    },
  });
  const current = await listBomsOn(db, businessToday(), [...new Set(lines.map((line) => line.productId))]);
  return lines
    .filter((line) => current.some((bom) => bom.id === line.bomId))
    .map(({ quantity, bom }) => ({ quantity, product: bom.product }));
}
