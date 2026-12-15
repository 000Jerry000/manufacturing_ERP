"use server";

import { z } from "zod";
import type {
  ItemLookupOption,
  LineItemOption,
  LookupOption,
  SalesCustomerOption,
} from "@/features/lookup/types";
import { canViewMaterialCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { plainText } from "@/lib/fields";
import { codeNameKanaFilter } from "@/lib/search-text";
import {
  toLineItemOption,
  toProductionOrderOption,
  toPurchaseItemOption,
  toSalesCustomerOption,
} from "@/features/lookup/options";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

/**
 * 登録画面の選択欄で使う検索。
 * 参照権限がなくても、登録に必要な人がコードと名称だけは選べるようにしている。
 * 停止中のものは新しく選べないため、有効なものだけを返す。
 */
const LIMIT = 20;
const schema = z.object({ query: plainText.max(50) });

export const lookupCustomersAction = authorizedAction({
  permission: ["customers.view", "products.edit", "inspections.edit"],
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> =>
    db.customer.findMany({
      where: { isActive: true, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      select: { id: true, code: true, name: true },
    }),
});

/** 取引を停止した得意先からも、残っている売掛金が入金されることがある */
export const lookupPayersAction = authorizedAction({
  permission: "payments.edit",
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> =>
    db.customer.findMany({
      where: query ? { OR: codeNameKanaFilter(query) } : {},
      orderBy: [{ isActive: "desc" }, { code: "asc" }],
      take: LIMIT,
      select: { id: true, code: true, name: true },
    }),
});

/** 棚卸で見つかった品目。使用を停止した品目も、現物が残っていれば数える */
export const lookupStocktakeItemsAction = authorizedAction({
  permission: "stocktakes.edit",
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> => {
    const rows = await db.item.findMany({
      where: query
        ? {
            OR: [
              { code: { contains: query.normalize("NFKC"), mode: "insensitive" } },
              { name: { contains: query, mode: "insensitive" } },
            ],
          }
        : {},
      orderBy: [{ type: "desc" }, { code: "asc" }],
      take: LIMIT,
      select: { id: true, code: true, name: true, type: true },
    });
    return rows.map(({ type, ...row }) => ({ ...row, description: ITEM_TYPE_LABELS[type] }));
  },
});

export const lookupSuppliersAction = authorizedAction({
  permission: [
    "suppliers.view",
    "materials.edit",
    "processes.edit",
    "purchaseOrders.edit",
    "purchaseRequests.edit",
    "inspections.edit",
    "quotations.edit",
    "productionPlans.edit",
  ],
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> =>
    db.supplier.findMany({
      where: { isActive: true, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      select: { id: true, code: true, name: true },
    }),
});

/** 材料や部品を発注するときに選ぶ、製造の終わっていない指示書 */
export const lookupProductionOrdersAction = authorizedAction({
  permission: "purchaseOrders.edit",
  schema,
  handler: async (_context, { query }): Promise<LookupOption[]> => {
    const halfWidth = query.normalize("NFKC");
    const rows = await db.productionOrder.findMany({
      where: {
        status: { notIn: ["COMPLETED", "CANCELLED"] },
        ...(query && {
          OR: [
            { number: { contains: halfWidth, mode: "insensitive" } },
            { item: { code: { contains: halfWidth, mode: "insensitive" } } },
            { item: { name: { contains: query, mode: "insensitive" } } },
          ],
        }),
      },
      orderBy: { number: "desc" },
      take: LIMIT,
      select: { id: true, number: true, item: { select: { code: true, name: true } } },
    });
    return rows.map(toProductionOrderOption);
  },
});

export const lookupEmployeesAction = authorizedAction({
  permission: [
    "employees.view",
    "customers.edit",
    "quotations.edit",
    "salesOrders.edit",
    "productionPlans.edit",
    "productionOrders.edit",
    "processes.edit",
    "inspections.edit",
    "users.edit",
  ],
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
      description: ITEM_TYPE_LABELS[type],
    }));
  },
});

/** 見積・受注で選ぶ得意先。選んだときに取引条件を伝票へ書き込む */
export const lookupSalesCustomersAction = authorizedAction({
  permission: ["quotations.edit", "salesOrders.edit"],
  schema,
  handler: async (_context, { query }): Promise<SalesCustomerOption[]> => {
    const rows = await db.customer.findMany({
      where: { isActive: true, ...(query && { OR: codeNameKanaFilter(query) }) },
      orderBy: { code: "asc" },
      take: LIMIT,
      include: { salesRep: { select: { id: true, code: true, name: true, retirementDate: true } } },
    });
    return rows.map(toSalesCustomerOption);
  },
});

/** 見積・受注の明細で選ぶ製品。得意先の専用品を先に表示する */
export const lookupSalesProductsAction = authorizedAction({
  permission: ["quotations.edit", "salesOrders.edit"],
  schema: schema.extend({ customerId: z.union([z.literal(""), z.uuid()]) }),
  handler: async (_context, { query, customerId }): Promise<LineItemOption[]> => {
    const halfWidth = query.normalize("NFKC");
    const rows = await db.product.findMany({
      where: {
        item: { isActive: true },
        // ほかの得意先の専用品は選べないようにする
        OR: [{ customerId: null }, ...(customerId ? [{ customerId }] : [])],
        ...(query && {
          AND: {
            OR: [
              { item: { code: { contains: halfWidth, mode: "insensitive" } } },
              { item: { name: { contains: query, mode: "insensitive" } } },
              { drawingNumber: { contains: halfWidth, mode: "insensitive" } },
            ],
          },
        }),
      },
      orderBy: [{ customerId: { sort: "asc", nulls: "last" } }, { item: { code: "asc" } }],
      take: LIMIT,
      include: { item: true },
    });
    return rows.map(toLineItemOption);
  },
});

/** 生産を計画できる製品(工程を登録済みのもの) */
export const lookupPlannableProductsAction = authorizedAction({
  permission: ["productionPlans.edit"],
  schema,
  handler: async (_context, { query }): Promise<ItemLookupOption[]> => {
    const halfWidth = query.normalize("NFKC");
    const rows = await db.product.findMany({
      where: {
        item: { isActive: true },
        routings: { some: { isCurrent: true, steps: { some: {} } } },
        ...(query && {
          OR: [
            { item: { code: { contains: halfWidth, mode: "insensitive" } } },
            { item: { name: { contains: query, mode: "insensitive" } } },
            { drawingNumber: { contains: halfWidth, mode: "insensitive" } },
          ],
        }),
      },
      orderBy: { item: { code: "asc" } },
      take: LIMIT,
      include: { item: true },
    });
    return rows.map(({ item, drawingNumber }) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit,
      description: drawingNumber,
    }));
  },
});

/** 発注と購買依頼の明細で選ぶ材料。検索語がなければ、選んだ仕入先の材料を表示する */
export const lookupPurchaseItemsAction = authorizedAction({
  permission: ["purchaseOrders.edit", "purchaseRequests.edit"],
  schema: schema.extend({ supplierId: z.union([z.literal(""), z.uuid()]) }),
  handler: async ({ actor }, { query, supplierId }): Promise<LineItemOption[]> => {
    const halfWidth = query.normalize("NFKC");
    const rows = await db.material.findMany({
      where: {
        item: { isActive: true },
        ...(query
          ? {
              OR: [
                { item: { code: { contains: halfWidth, mode: "insensitive" } } },
                { item: { name: { contains: query, mode: "insensitive" } } },
                { grade: { contains: halfWidth, mode: "insensitive" } },
              ],
            }
          : supplierId && { defaultSupplierId: supplierId }),
      },
      orderBy: { item: { code: "asc" } },
      take: LIMIT,
      include: { item: true, defaultSupplier: true },
    });
    const showPrice = canViewMaterialCost(actor.permissions);
    return rows.map((row) => toPurchaseItemOption(row, showPrice));
  },
});
