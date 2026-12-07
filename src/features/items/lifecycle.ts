import "server-only";
import type { ItemType } from "@/generated/prisma/enums";
import { defineLifecycle } from "@/server/masters";

const defineItemLifecycle = (type: ItemType, entityType: "product" | "material", noun: string) =>
  defineLifecycle({
    table: "items",
    entityType,
    noun,
    statusLabels: { active: "使用中", inactive: "使用停止" },
    // 製品の権限で材料を(またはその逆を)操作できないよう、種類も条件に含める
    find: (tx, id) => tx.item.findUnique({ where: { id, type } }),
    setActive: (tx, id, isActive) =>
      tx.item.update({ where: { id, type }, data: { isActive, version: { increment: 1 } } }),
    remove: (tx, id) => tx.item.delete({ where: { id, type } }),
  });

export const productLifecycle = defineItemLifecycle("PRODUCT", "product", "製品");
export const materialLifecycle = defineItemLifecycle("MATERIAL", "material", "材料");
