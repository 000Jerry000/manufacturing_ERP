"use server";

import { z } from "zod";
import type { ItemLookupOption, LookupOption } from "@/features/lookup/types";
import { codeNameKanaFilter } from "@/lib/search-text";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

/**
 * 登録画面の選択欄で使う検索。
 * 参照権限がなくても、登録に必要な人がコードと名称だけは選べるようにしている。
 * 停止中のものは新しく選べないため、有効なものだけを返す。
 */
const LIMIT = 20;
const schema = z.object({ query: z.string().trim().max(50) });

export const lookupCustomersAction = authorizedAction({
  permission: ["customers.view", "products.edit"],
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> =>
    db.customer.findMany({
      where: { isActive: true, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      select: { id: true, code: true, name: true },
    }),
});

export const lookupSuppliersAction = authorizedAction({
  permission: ["suppliers.view", "materials.edit"],
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> =>
    db.supplier.findMany({
      where: { isActive: true, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      select: { id: true, code: true, name: true },
    }),
});

export const lookupEmployeesAction = authorizedAction({
  permission: ["employees.view", "customers.edit", "users.edit"],
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> => {
    const rows = await db.employee.findMany({
      where: { retirementDate: null, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      select: { id: true, code: true, name: true, department: { select: { name: true } } },
    });
    return rows.map(({ department, ...row }) => ({ ...row, description: department.name }));
  },
});

/** 製品の構成に使う品目(材料と、ほかの製品・半製品) */
export const lookupComponentsAction = authorizedAction({
  permission: ["products.edit"],
  schema: schema.extend({ excludeId: z.uuid() }),
  handler: async (_context, { query, excludeId }): Promise<ItemLookupOption[]> => {
    const rows = await db.item.findMany({
      where: {
        isActive: true,
        id: { not: excludeId },
        ...(query && {
          OR: [
            { code: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
            { material: { grade: { contains: query.normalize("NFKC"), mode: "insensitive" } } },
          ],
        }),
      },
      orderBy: [{ type: "desc" }, { code: "asc" }],
      take: LIMIT,
      select: { id: true, code: true, name: true, unit: true, type: true },
    });
    return rows.map(({ type, ...row }) => ({
      ...row,
      description: type === "MATERIAL" ? "材料" : "製品",
    }));
  },
});
