import "server-only";
import { assertSelectableCategory } from "@/features/categories/service";
import { assertUnitChangeable } from "@/features/items/unit";
import { PRODUCT_COLUMNS } from "@/features/products/columns";
import { productInclude } from "@/features/products/queries";
import type { CreateProductInput, ProductInput } from "@/features/products/schema";
import { describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

function splitInput(input: ProductInput) {
  const { categoryId, drawingNumber, revision, customerId, standardPrice, ...common } = input;
  const { name, unit, standardCost, safetyStock, leadTimeDays, notes } = common;
  return {
    item: { name, unit, standardCost, safetyStock, leadTimeDays, notes },
    product: { categoryId, drawingNumber, revision, customerId, standardPrice },
  };
}

export async function createProduct(context: ServiceContext, input: CreateProductInput) {
  return db
    .$transaction(async (tx) => {
      const code =
        input.code ||
        (await nextMasterCode(tx, {
          key: "product",
          prefix: "P",
          digits: 5,
          isTaken: async (value) => (await tx.item.count({ where: { code: value } })) > 0,
        }));
      assertSelectableCategory(await tx.productCategory.findUnique({ where: { id: input.categoryId } }));
      const data = splitInput(input);
      const item = await tx.item.create({ data: { ...data.item, type: "PRODUCT", code } });
      const row = await tx.product.create({
        data: { ...data.product, itemId: item.id },
        include: productInclude,
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "product",
        entityId: item.id,
        entityLabel: `${item.code} ${item.name}`,
        summary: `製品「${item.code} ${item.name}」を登録しました`,
        changes: diffDescriptions({}, describe(PRODUCT_COLUMNS, row)),
      });
      return { id: item.id, code: item.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateProduct(
  context: ServiceContext,
  id: string,
  version: number,
  input: ProductInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "items", id, version);
    const before = await tx.product.findUniqueOrThrow({
      where: { itemId: id },
      include: productInclude,
    });
    assertSelectableCategory(
      await tx.productCategory.findUnique({ where: { id: input.categoryId } }),
      before.categoryId,
    );
    await assertUnitChangeable(tx, id, { before: before.item.unit, after: input.unit });
    const data = splitInput(input);
    await tx.item.update({ where: { id }, data: { ...data.item, version: { increment: 1 } } });
    const after = await tx.product.update({
      where: { itemId: id },
      data: data.product,
      include: productInclude,
    });
    const changes = diffDescriptions(
      describe(PRODUCT_COLUMNS, before),
      describe(PRODUCT_COLUMNS, after),
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: id,
      entityLabel: `${after.item.code} ${after.item.name}`,
      summary: `製品「${after.item.code} ${after.item.name}」を変更しました`,
      changes,
    });
  });
}
