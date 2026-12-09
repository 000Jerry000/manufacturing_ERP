import "server-only";
import { assertSelectableCategory } from "@/features/categories/service";
import { assertUnitChangeable } from "@/features/items/unit";
import { MATERIAL_COLUMNS } from "@/features/materials/columns";
import { materialInclude } from "@/features/materials/queries";
import type { CreateMaterialInput, MaterialInput } from "@/features/materials/schema";
import { describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

function splitInput(input: MaterialInput) {
  const { categoryId, grade, dimensions, orderLot, reorderPoint, defaultSupplierId, ...common } = input;
  const { name, unit, standardCost, safetyStock, leadTimeDays, notes } = common;
  return {
    item: { name, unit, standardCost, safetyStock, leadTimeDays, notes },
    material: { categoryId, grade, dimensions, orderLot, reorderPoint, defaultSupplierId },
  };
}

export async function createMaterial(context: ServiceContext, input: CreateMaterialInput) {
  return db
    .$transaction(async (tx) => {
      const code =
        input.code ||
        (await nextMasterCode(tx, {
          key: "material",
          prefix: "M",
          digits: 5,
          isTaken: async (value) => (await tx.item.count({ where: { code: value } })) > 0,
        }));
      assertSelectableCategory(await tx.materialCategory.findUnique({ where: { id: input.categoryId } }));
      const data = splitInput(input);
      const item = await tx.item.create({ data: { ...data.item, type: "MATERIAL", code } });
      const row = await tx.material.create({
        data: { ...data.material, itemId: item.id },
        include: materialInclude,
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "material",
        entityId: item.id,
        entityLabel: `${item.code} ${item.name}`,
        summary: `材料「${item.code} ${item.name}」を登録しました`,
        changes: diffDescriptions({}, describe(MATERIAL_COLUMNS, row)),
      });
      return { id: item.id, code: item.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateMaterial(
  context: ServiceContext,
  id: string,
  version: number,
  input: MaterialInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "items", id, version);
    const before = await tx.material.findUniqueOrThrow({
      where: { itemId: id },
      include: materialInclude,
    });
    assertSelectableCategory(
      await tx.materialCategory.findUnique({ where: { id: input.categoryId } }),
      before.categoryId,
    );
    await assertUnitChangeable(tx, id, { before: before.item.unit, after: input.unit });
    const data = splitInput(input);
    await tx.item.update({ where: { id }, data: { ...data.item, version: { increment: 1 } } });
    const after = await tx.material.update({
      where: { itemId: id },
      data: data.material,
      include: materialInclude,
    });
    const changes = diffDescriptions(
      describe(MATERIAL_COLUMNS, before),
      describe(MATERIAL_COLUMNS, after),
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "material",
      entityId: id,
      entityLabel: `${after.item.code} ${after.item.name}`,
      summary: `材料「${after.item.code} ${after.item.name}」を変更しました`,
      changes,
    });
  });
}
