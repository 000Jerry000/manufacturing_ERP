"use server";

import { z } from "zod";
import { reviseStandardSchema, standardSchema } from "@/features/inspection-standards/schema";
import * as service from "@/features/inspection-standards/service";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import type { ItemLookupOption } from "@/features/lookup/types";
import type { ItemType } from "@/generated/prisma/enums";
import { plainText, versionedId } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { db } from "@/server/db";

export const createStandardAction = authorizedMutation({
  permission: "inspections.edit",
  schema: standardSchema,
  handler: service.createStandard,
});

export const reviseStandardAction = authorizedMutation({
  permission: "inspections.edit",
  schema: reviseStandardSchema,
  handler: (context, { values, ...target }) => service.reviseStandard(context, target, values),
});

export const retireStandardAction = authorizedMutation({
  permission: "inspections.edit",
  schema: versionedId,
  handler: service.retireStandard,
});

export type InspectedItemOption = ItemLookupOption & { type: ItemType };

/** 検査基準と不適合で選ぶ品目 */
export const lookupInspectedItemsAction = authorizedAction({
  permission: "inspections.edit",
  schema: z.object({ query: plainText.max(50) }),
  handler: async (_context, { query }): Promise<InspectedItemOption[]> => {
    const rows = await db.item.findMany({
      where: {
        isActive: true,
        ...(query && {
          OR: [
            { code: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
            { product: { drawingNumber: { contains: query.normalize("NFKC"), mode: "insensitive" } } },
          ],
        }),
      },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      take: 20,
      select: { id: true, code: true, name: true, unit: true, type: true },
    });
    return rows.map((row) => ({ ...row, description: ITEM_TYPE_LABELS[row.type] }));
  },
});
