import "server-only";
import type { SupplierListParams } from "@/features/suppliers/schema";
import type { Prisma } from "@/generated/prisma/client";
import { codeNameKanaFilter } from "@/lib/search-text";
import { db } from "@/server/db";

/** 呼び出し側で suppliers.view を確認してから使うこと */

function whereOf({ q, category, status }: SupplierListParams): Prisma.SupplierWhereInput {
  return {
    ...(q && {
      OR: [...codeNameKanaFilter(q), { contactName: { contains: q } }, { phone: { contains: q } }],
    }),
    ...(category !== "ALL" && { category }),
    ...(status !== "all" && { isActive: status === "active" }),
  };
}

const orderOf = ({ sort, dir }: SupplierListParams): Prisma.SupplierOrderByWithRelationInput[] => [
  { [sort]: dir },
  { id: "asc" },
];

export async function listSuppliers(params: SupplierListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.supplier.count({ where }),
    db.supplier.findMany({
      where,
      orderBy: orderOf(params),
      skip: (params.page - 1) * params.size,
      take: params.size,
    }),
  ]);
  return { total, rows };
}

export async function listSuppliersForExport(params: SupplierListParams) {
  return db.supplier.findMany({ where: whereOf(params), orderBy: orderOf(params) });
}

export async function getSupplier(id: string) {
  return db.supplier.findUnique({ where: { id } });
}

export async function listSupplierMaterials(supplierId: string) {
  return db.material.findMany({
    where: { defaultSupplierId: supplierId },
    orderBy: { item: { code: "asc" } },
    select: {
      itemId: true,
      grade: true,
      item: { select: { code: true, name: true, isActive: true } },
    },
  });
}

export async function listSupplierOrders(supplierId: string) {
  return db.purchaseOrder.findMany({
    where: { supplierId },
    include: { lines: { select: { receivedQuantity: true } } },
    orderBy: { number: "desc" },
    take: 10,
  });
}

/** 絞り込みの選択肢。取引を止めた仕入先も、過去の記録を探すために含める */
export async function listSupplierOptions() {
  return db.supplier.findMany({ orderBy: { code: "asc" }, select: { id: true, name: true } });
}
