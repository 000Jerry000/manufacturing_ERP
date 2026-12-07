import "server-only";
import type { ProductListParams } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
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

/** 使用中の部品構成。構成を登録していない製品では null */
export async function getCurrentBom(tx: DbClient, productId: string) {
  return tx.bom.findFirst({
    where: { productId, isCurrent: true },
    include: { lines: { orderBy: { lineNumber: "asc" }, include: bomLineInclude } },
  });
}

export async function listBomLines(productId: string): Promise<BomLineRow[]> {
  return (await getCurrentBom(db, productId))?.lines ?? [];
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


/** この品目を構成に含む製品(逆展開) */
export async function listWhereUsed(itemId: string) {
  const lines = await db.bomLine.findMany({
    where: { componentItemId: itemId, bom: { isCurrent: true } },
    orderBy: { bom: { product: { item: { code: "asc" } } } },
    select: {
      quantity: true,
      bom: {
        select: {
          product: { select: { itemId: true, item: { select: { code: true, name: true, isActive: true } } } },
        },
      },
    },
  });
  return lines.map(({ quantity, bom }) => ({ quantity, product: bom.product }));
}
