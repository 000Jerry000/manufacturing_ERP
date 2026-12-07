import "server-only";
import { explodeBom, totalRequirements } from "@/features/boms/explosion";
import { type BomCalculationParams, type BomListParams, withPeriods } from "@/features/boms/schema";
import { getPositions } from "@/features/inventory/positions";
import { type BomRow, getBom, getBomOn, listBomsOn } from "@/features/products/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で products.view を確認してから使うこと */

const listInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, isActive: true } },
  category: { select: { name: true } },
  boms: {
    select: { id: true, revision: true, effectiveFrom: true, _count: { select: { lines: true } } },
  },
} satisfies Prisma.ProductInclude;

function whereOf({ q, category, status }: BomListParams): Prisma.ProductWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { drawingNumber: { contains: halfWidth, mode: "insensitive" } },
        // 部材の側から、使っている製品を探せるようにする
        { boms: { some: { lines: { some: { component: { code: { equals: halfWidth, mode: "insensitive" } } } } } } },
      ],
    }),
    ...(category !== "ALL" && { category: { code: category } }),
    ...(status !== "all" && { item: { isActive: true } }),
    ...(status === "FUTURE" && { boms: { some: { effectiveFrom: { gt: fromIsoDate(businessToday()) } } } }),
    ...(status === "NONE" && { boms: { none: {} } }),
  };
}

type ProductWithBoms = Prisma.ProductGetPayload<{ include: typeof listInclude }>;

/** いま使っている版と、これから使う版を選ぶ */
function summarize({ boms, ...product }: ProductWithBoms, today: string) {
  const versions = withPeriods(boms, today);
  return {
    ...product,
    versionCount: versions.length,
    current: versions.find((row) => row.status === "CURRENT") ?? null,
    next: versions.findLast((row) => row.status === "FUTURE") ?? null,
  };
}

export type BomListRow = ReturnType<typeof summarize>;

const orderOf = ({ sort, dir }: BomListParams): Prisma.ProductOrderByWithRelationInput[] => [
  { item: { [sort]: dir } },
  { itemId: "asc" },
];

export async function listBoms(params: BomListParams) {
  const where = whereOf(params);
  const today = businessToday();
  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows: rows.map((row) => summarize(row, today)) };
}

export async function listBomsForExport(params: BomListParams) {
  const today = businessToday();
  const rows = await db.product.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
  return rows.map((row) => summarize(row, today));
}

/** 製品の部品構成の、すべての版 */
export async function listBomVersions(productId: string) {
  const rows = await db.bom.findMany({
    where: { productId },
    include: {
      createdBy: { select: { name: true } },
      _count: { select: { lines: true, productionOrders: true } },
    },
  });
  return withPeriods(rows, businessToday());
}

export type BomVersionRow = Awaited<ReturnType<typeof listBomVersions>>[number];

/** 半製品の構成を、材料に行き着くまで読み込む */
async function loadComponentBoms(root: BomRow, isoDate: string) {
  const boms = new Map<string, BomRow>();
  let productIds = componentProducts(root);
  while (productIds.length > 0) {
    const found = await listBomsOn(db, isoDate, productIds);
    for (const bom of found) boms.set(bom.productId, bom);
    productIds = [...new Set(found.flatMap(componentProducts))].filter((id) => !boms.has(id));
  }
  return boms;
}

const componentProducts = (bom: BomRow) =>
  bom.lines.filter((line) => line.component.type === "PRODUCT").map((line) => line.componentItemId);

/**
 * 製造数に対する必要数を計算する。
 * 版を指定しなければ基準日に使う版を、半製品は常に基準日に使う版をたどる。
 */
export async function calculateRequirements(
  productId: string,
  { quantity, date, version }: BomCalculationParams,
) {
  const versions = await listBomVersions(productId);
  const today = businessToday();
  const chosen = versions.find((row) => row.revision === version);
  // 適用前の版を見るときは、その版を使い始める日の構成で計算する
  const baseDate = date || (chosen && chosen.from > today ? chosen.from : today);
  const root = chosen ? await getBom(chosen.id) : await getBomOn(db, productId, baseDate);
  if (!root) return { versions, baseDate, root: null, tree: [], totals: [] };
  const tree = explodeBom(root, quantity, await loadComponentBoms(root, baseDate));
  const totals = totalRequirements(tree);
  const positions = new Map(
    (await getPositions(db, { itemIds: totals.map((row) => row.component.id) })).map((row) => [row.itemId, row]),
  );
  return {
    versions,
    baseDate,
    root: { id: root.id, revision: root.revision },
    tree,
    totals: totals.map((row) => ({ ...row, position: positions.get(row.component.id)! })),
  };
}

export type RequirementRow = Awaited<ReturnType<typeof calculateRequirements>>["totals"][number];
