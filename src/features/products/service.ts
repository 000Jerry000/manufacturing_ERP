import "server-only";
import { PRODUCT_COLUMNS } from "@/features/products/columns";
import { type BomLineRow, bomLineInclude, productInclude } from "@/features/products/queries";
import type { BomInput, CreateProductInput, ProductInput } from "@/features/products/schema";
import { Prisma } from "@/generated/prisma/client";
import { type Description, describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

function splitInput(input: ProductInput) {
  const { category, drawingNumber, revision, customerId, standardPrice, ...common } = input;
  const { name, unit, standardCost, safetyStock, leadTimeDays, notes } = common;
  return {
    item: { name, unit, standardCost, safetyStock, leadTimeDays, notes },
    product: { category, drawingNumber, revision, customerId, standardPrice },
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
      FROM bom_lines line JOIN descendants ON line.product_id = descendants.id
    )
    SELECT 1 FROM descendants WHERE id = ${productId}::uuid LIMIT 1`;
  if (found.length > 0) {
    throw new BusinessError(
      "部材の構成をたどると、この製品自身が含まれてしまうため登録できません。部材の構成を確認してください。",
    );
  }
}

/** 製品の部品構成を、渡された内容に置き換える */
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
    const product = await tx.product.findUnique({
      where: { itemId: productId },
      include: { item: true, bomLines: { include: bomLineInclude } },
    });
    if (!product) throw new BusinessError("対象の製品が見つかりません。");

    const componentIds = lines.map((line) => line.componentItemId);
    const components = await tx.item.findMany({ where: { id: { in: componentIds } } });
    const alreadyUsed = new Set(product.bomLines.map((line) => line.componentItemId));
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

    await tx.bomLine.deleteMany({ where: { productId } });
    await tx.bomLine.createMany({
      data: lines.map((line, index) => ({ ...line, productId, lineNumber: index + 1 })),
    });
    await tx.item.update({ where: { id: productId }, data: { version: { increment: 1 } } });

    const after = await tx.bomLine.findMany({ where: { productId }, include: bomLineInclude });
    const beforeText = describeBom(product.bomLines);
    const afterText = describeBom(after);
    const changes = {
      ...diffDescriptions(beforeText, afterText),
      ...Object.fromEntries(
        Object.entries(beforeText)
          .filter(([label]) => !(label in afterText))
          .map(([label, value]) => [label, { before: value, after: "" }]),
      ),
    };
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: productId,
      entityLabel: `${product.item.code} ${product.item.name}`,
      summary: `製品「${product.item.code} ${product.item.name}」の部品構成を変更しました(${lines.length}点)`,
      changes,
    });
  });
}
