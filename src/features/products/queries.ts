import "server-only";
import type { ProductListParams } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

/** 呼び出し側で products.view を確認し、価格は features/items/access.ts に従って表示すること */

export const productInclude = {
  item: true,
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
    ...(category !== "ALL" && { category }),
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

export async function listBomLines(productId: string): Promise<BomLineRow[]> {
  return db.bomLine.findMany({
    where: { productId },
    orderBy: { lineNumber: "asc" },
    include: bomLineInclude,
  });
}

/** この品目を構成に含む製品(逆展開) */
export async function listWhereUsed(itemId: string) {
  return db.bomLine.findMany({
    where: { componentItemId: itemId },
    orderBy: { product: { item: { code: "asc" } } },
    select: {
      quantity: true,
      product: {
        select: { itemId: true, item: { select: { code: true, name: true, isActive: true } } },
      },
    },
  });
}
