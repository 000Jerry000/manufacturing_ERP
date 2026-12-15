import "server-only";
import { assertSelectableCategory } from "@/features/categories/service";
import { assertUnitChangeable } from "@/features/items/unit";
import { PRODUCT_COLUMNS } from "@/features/products/columns";
import { productInclude } from "@/features/products/queries";
import type { CreateProductInput, ProductInput } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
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

/** ほかの登録と同じトランザクションで、製品を登録する */
async function createProductIn(tx: Prisma.TransactionClient, context: ServiceContext, input: CreateProductInput) {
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
}

export async function createProduct(context: ServiceContext, input: CreateProductInput) {
  return db.$transaction((tx) => createProductIn(tx, context, input)).catch(rethrowDuplicateCode);
}

type QuotedPart = { name: string; drawingNumber: string; unit: CreateProductInput["unit"]; standardPrice: string };

/**
 * 見積した新規品を、その得意先の専用品として製品に登録し、ID を返す。
 * 同じ得意先に、品名と図番が同じ製品があれば、新しく作らずにそれを使う。
 */
export async function findOrCreateQuotedProduct(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  customerId: string,
  part: QuotedPart,
): Promise<string> {
  const existing = await tx.product.findFirst({
    where: {
      customerId,
      drawingNumber: part.drawingNumber,
      item: { name: part.name, unit: part.unit, isActive: true },
    },
    orderBy: { item: { code: "asc" } },
  });
  if (existing) return existing.itemId;
  const created = await createProductIn(tx, context, {
    ...part,
    code: "",
    customerId,
    categoryId: await unsortedCategory(tx, context),
    revision: "",
    standardCost: "0",
    safetyStock: "0",
    leadTimeDays: 0,
    notes: "",
  });
  return created.id;
}

/** 自動で登録した製品の区分。正しい区分は、あとから製品の画面で選び直す */
const UNSORTED = { code: "UNSORTED", name: "未分類" };

async function unsortedCategory(tx: Prisma.TransactionClient, context: ServiceContext): Promise<string> {
  const existing = await tx.productCategory.findFirst({
    where: { OR: [{ code: UNSORTED.code }, { name: UNSORTED.name }], isActive: true },
  });
  if (existing) return existing.id;
  const { _max } = await tx.productCategory.aggregate({ _max: { sortOrder: true } });
  const row = await tx.productCategory.upsert({
    where: { code: UNSORTED.code },
    create: { ...UNSORTED, sortOrder: (_max.sortOrder ?? 0) + 1 },
    update: { isActive: true, version: { increment: 1 } },
  });
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "productCategory",
    entityId: row.id,
    entityLabel: `${row.code} ${row.name}`,
    summary: `見積した新規品の登録のため、製品区分「${row.code} ${row.name}」を使えるようにしました`,
  });
  return row.id;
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
