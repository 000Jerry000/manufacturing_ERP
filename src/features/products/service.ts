import "server-only";
import { assertSelectableCategory } from "@/features/categories/service";
import { PRODUCT_COLUMNS } from "@/features/products/columns";
import { type BomLineRow, getCurrentBom, productInclude } from "@/features/products/queries";
import type { BomInput, CreateProductInput, ProductInput } from "@/features/products/schema";
import { Prisma } from "@/generated/prisma/client";
import { type Description, describe, diffDescriptions } from "@/lib/audit";
import { toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { withRemovedLabels } from "@/server/documents";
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

function describeBom(lines: BomLineRow[]): Description {
  return Object.fromEntries(
    lines.map((line) => [
      `${line.component.code} ${line.component.name}`,
      [
        `${line.quantity}${line.component.unit}`,
        !line.lossRate.isZero() && `ロス率 ${line.lossRate}%`,
        line.notes,
      ]
        .filter(Boolean)
        .join(" / "),
    ]),
  );
}

/** 部材をたどった先に自分自身が現れると、必要数を計算できなくなるため禁止する */
async function assertNoCycle(
  tx: Prisma.TransactionClient,
  productId: string,
  componentIds: string[],
) {
  if (componentIds.length === 0) return;
  const found = await tx.$queryRaw<unknown[]>`
    WITH RECURSIVE descendants(id) AS (
      SELECT unnest(${componentIds}::uuid[])
      UNION
      SELECT line.component_item_id
      FROM descendants
      JOIN boms ON boms.product_id = descendants.id AND boms.is_current
      JOIN bom_lines line ON line.bom_id = boms.id
    )
    SELECT 1 FROM descendants WHERE id = ${productId}::uuid LIMIT 1`;
  if (found.length > 0) {
    throw new BusinessError(
      "部材の構成をたどると、この製品自身が含まれてしまうため登録できません。部材の構成を確認してください。",
    );
  }
}

/** 並び順を含めて、構成の内容が同じかどうか */
const bomKey = (lines: { componentItemId: string; quantity: unknown; lossRate: unknown; notes: string }[]) =>
  JSON.stringify(
    lines.map((line) => [
      line.componentItemId,
      toDecimal(String(line.quantity)).toString(),
      toDecimal(String(line.lossRate)).toString(),
      line.notes,
    ]),
  );

/** 製品の部品構成の、新しい版を作る。前の版は、その構成で計画した製造指示のために残す */
export async function updateBom(
  context: ServiceContext,
  productId: string,
  version: number,
  { lines }: BomInput,
) {
  await db.$transaction(async (tx) => {
    // 別々の製品を同時に変更して循環ができることを防ぐため、構成の変更は 1 件ずつ処理する
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bom_lines'))`;
    await lockRow(tx, "items", productId, version);
    const product = await tx.product.findUnique({ where: { itemId: productId }, include: { item: true } });
    if (!product) throw new BusinessError("対象の製品が見つかりません。");
    const current = await getCurrentBom(tx, productId);
    const before = current?.lines ?? [];
    if (bomKey(before) === bomKey(lines)) return;

    const componentIds = lines.map((line) => line.componentItemId);
    const components = await tx.item.findMany({ where: { id: { in: componentIds } } });
    const alreadyUsed = new Set(before.map((line) => line.componentItemId));
    lines.forEach((line, index) => {
      const component = components.find((item) => item.id === line.componentItemId);
      const message = !component
        ? "選択した部材が見つかりません"
        : !component.isActive && !alreadyUsed.has(component.id)
          ? "使用停止の品目は、新しく追加できません"
          : null;
      if (message) {
        throw new BusinessError(`${index + 1}行目: ${message}。`, {
          [`lines.${index}.componentItemId`]: message,
        });
      }
    });
    await assertNoCycle(tx, productId, componentIds);

    if (current) await tx.bom.update({ where: { id: current.id }, data: { isCurrent: false } });
    const { _max: latest } = await tx.bom.aggregate({ where: { productId }, _max: { revision: true } });
    const revision = (latest.revision ?? 0) + 1;
    await tx.bom.create({
      data: {
        productId,
        revision,
        createdById: context.actor?.id,
        createdAt: context.now,
        lines: { create: lines.map((line, index) => ({ ...line, lineNumber: index + 1 })) },
      },
    });
    await tx.item.update({ where: { id: productId }, data: { version: { increment: 1 } } });

    const beforeText = describeBom(before);
    const afterText = describeBom((await getCurrentBom(tx, productId))!.lines);
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: productId,
      entityLabel: `${product.item.code} ${product.item.name}`,
      summary: `製品「${product.item.code} ${product.item.name}」の部品構成を変更しました(第${revision}版、${lines.length}点)`,
      changes: diffDescriptions(beforeText, withRemovedLabels(beforeText, afterText)),
    });
  });
}
