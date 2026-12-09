import "server-only";
import { MATERIAL_COLUMNS } from "@/features/materials/columns";
import { materialInclude } from "@/features/materials/queries";
import { PRODUCT_COLUMNS } from "@/features/products/columns";
import { productInclude } from "@/features/products/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { ItemType } from "@/generated/prisma/enums";
import { type Description, describe } from "@/lib/audit";
import { defineLifecycle } from "@/server/masters";

type ItemLifecycleOptions = {
  type: ItemType;
  entityType: "product" | "material";
  noun: string;
  describeItem: (tx: Prisma.TransactionClient, itemId: string) => Promise<Description>;
};

const defineItemLifecycle = ({ type, entityType, noun, describeItem }: ItemLifecycleOptions) =>
  defineLifecycle({
    table: "items",
    entityType,
    noun,
    statusLabels: { active: "使用中", inactive: "使用停止" },
    // 製品の権限で材料を(またはその逆を)操作できないよう、種類も条件に含める
    find: async (tx, id) => {
      const item = await tx.item.findUnique({ where: { id, type } });
      return item && { ...item, description: await describeItem(tx, id) };
    },
    describe: ({ description }) => description,
    setActive: (tx, id, isActive) =>
      tx.item.update({ where: { id, type }, data: { isActive, version: { increment: 1 } } }),
    remove: (tx, id) => tx.item.delete({ where: { id, type } }),
  });

export const productLifecycle = defineItemLifecycle({
  type: "PRODUCT",
  entityType: "product",
  noun: "製品",
  describeItem: async (tx, itemId) =>
    describe(PRODUCT_COLUMNS, await tx.product.findUniqueOrThrow({ where: { itemId }, include: productInclude })),
});

export const materialLifecycle = defineItemLifecycle({
  type: "MATERIAL",
  entityType: "material",
  noun: "材料",
  describeItem: async (tx, itemId) =>
    describe(MATERIAL_COLUMNS, await tx.material.findUniqueOrThrow({ where: { itemId }, include: materialInclude })),
});
