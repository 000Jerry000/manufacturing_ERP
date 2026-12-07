import "server-only";
import type { MaterialListParams } from "@/features/materials/schema";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

/** 呼び出し側で materials.view を確認し、単価は canViewMaterialCost に従って表示すること */

export const materialInclude = {
  item: true,
  category: { select: { id: true, code: true, name: true } },
  defaultSupplier: { select: { id: true, code: true, name: true } },
} satisfies Prisma.MaterialInclude;

export type MaterialRow = Prisma.MaterialGetPayload<{ include: typeof materialInclude }>;

function whereOf({ q, category, status }: MaterialListParams): Prisma.MaterialWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { grade: { contains: halfWidth, mode: "insensitive" } },
        { dimensions: { contains: q } },
        { defaultSupplier: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(category !== "ALL" && { category: { code: category } }),
    ...(status !== "all" && { item: { isActive: status === "active" } }),
  };
}

const orderOf = ({ sort, dir }: MaterialListParams): Prisma.MaterialOrderByWithRelationInput[] => [
  { item: { [sort]: dir } },
  { itemId: "asc" },
];

export async function listMaterials(params: MaterialListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.material.count({ where }),
    db.material.findMany({
      where,
      include: materialInclude,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listMaterialsForExport(params: MaterialListParams) {
  return db.material.findMany({
    where: whereOf(params),
    include: materialInclude,
    orderBy: orderOf(params),
  });
}

export async function getMaterial(id: string) {
  return db.material.findUnique({ where: { itemId: id }, include: materialInclude });
}
