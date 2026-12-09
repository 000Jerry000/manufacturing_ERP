import "server-only";
import { type BomLineRow, bomInclude, getBomOn } from "@/features/products/queries";
import type { BomInput } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
import { type Description, diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, formatDate, fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";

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

/** 別々の製品を同時に変更して循環ができることを防ぐため、構成の変更は 1 件ずつ処理する */
const lockBoms = (tx: Prisma.TransactionClient) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bom_lines'))`;

/**
 * 部材をたどった先に自分自身が現れると、必要数を計算できなくなるため禁止する。
 * いま使っている版と、これから使う版をたどる。
 */
async function assertNoCycle(tx: Prisma.TransactionClient, productId: string, componentIds: string[], today: string) {
  if (componentIds.length === 0) return;
  const found = await tx.$queryRaw<unknown[]>`
    WITH RECURSIVE live AS (
      SELECT id, product_id FROM boms WHERE effective_from > ${today}::date
      UNION
      (SELECT DISTINCT ON (product_id) id, product_id FROM boms WHERE effective_from <= ${today}::date
       ORDER BY product_id, effective_from DESC, revision DESC)
    ),
    descendants(id) AS (
      SELECT unnest(${componentIds}::uuid[])
      UNION
      SELECT line.component_item_id
      FROM descendants
      JOIN live ON live.product_id = descendants.id
      JOIN bom_lines line ON line.bom_id = live.id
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

/**
 * 製品の部品構成の、新しい版を作る。前の版は、その構成で計画した製造指示のために残す。
 * 適用開始日から使うため、設計変更を前もって登録できる。
 * 作った版の番号を返す。内容が同じで、版を作らなかったときは null。
 */
export async function updateBom(
  context: ServiceContext,
  productId: string,
  version: number,
  { effectiveFrom, notes, lines }: BomInput,
): Promise<{ revision: number | null }> {
  return db.$transaction(async (tx) => {
    await lockBoms(tx);
    await lockRow(tx, "items", productId, version);
    const product = await tx.product.findUnique({ where: { itemId: productId }, include: { item: true } });
    if (!product) throw new BusinessError("対象の製品が見つかりません。");
    const today = businessToday(nowOf(context));
    const { _max: latest } = await tx.bom.aggregate({ where: { productId }, _max: { revision: true } });
    if (latest.revision && effectiveFrom < today) {
      const message = "今日以降の日付を入力してください。";
      throw new BusinessError(message, { effectiveFrom: message });
    }
    // 適用開始日に使うはずだった版と比べる
    const replaced = await getBomOn(tx, productId, effectiveFrom);
    const before = replaced?.lines ?? [];
    if (replaced ? bomKey(before) === bomKey(lines) : lines.length === 0) return { revision: null };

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
    await assertNoCycle(tx, productId, componentIds, today);

    const revision = (latest.revision ?? 0) + 1;
    await tx.bom.create({
      data: {
        productId,
        revision,
        effectiveFrom: fromIsoDate(effectiveFrom),
        notes,
        createdById: context.actor?.id,
        createdAt: context.now,
        lines: { create: lines.map((line, index) => ({ ...line, lineNumber: index + 1 })) },
      },
    });
    await tx.item.update({ where: { id: productId }, data: { version: { increment: 1 } } });

    const beforeText = describeBom(before);
    const afterText = describeBom((await getBomOn(tx, productId, effectiveFrom))!.lines);
    const label = `${product.item.code} ${product.item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: productId,
      entityLabel: label,
      summary: `製品「${label}」の部品構成を変更しました(第${revision}版、${formatDate(fromIsoDate(effectiveFrom))}から適用、${lines.length}点)`,
      changes: {
        ...diffDescriptions(beforeText, withRemovedLabels(beforeText, afterText)),
        ...(notes && { 変更の理由: { before: "", after: notes } }),
      },
    });
    return { revision };
  });
}

/** まだ適用していない版を取り消す。この版で立てた計画があれば、先に計画を変更する */
export async function removeBomVersion(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    await lockBoms(tx);
    const bom = await tx.bom.findUnique({
      where: { id },
      include: { ...bomInclude, product: { include: { item: true } } },
    });
    if (!bom) throw new BusinessError("対象の版が見つかりません。画面を再読み込みしてください。");
    if (toIsoDate(bom.effectiveFrom) <= businessToday(nowOf(context))) {
      throw new BusinessError("適用が始まった版は取り消せません。正しい内容で、新しい版を登録してください。");
    }
    const order = await tx.productionOrder.findFirst({ where: { bomId: id }, orderBy: { number: "asc" } });
    if (order) {
      throw new BusinessError(`生産計画「${order.number}」がこの版を使っているため、取り消せません。`);
    }
    // 明細は、外部キーの連鎖で一緒に消える
    await tx.bom.delete({ where: { id } });
    await tx.item.update({ where: { id: bom.productId }, data: { version: { increment: 1 } } });
    const label = `${bom.product.item.code} ${bom.product.item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: bom.productId,
      entityLabel: label,
      summary: `製品「${label}」の部品構成の第${bom.revision}版(${formatDate(bom.effectiveFrom)}から適用)を取り消しました`,
      changes: removedDescription(describeBom(bom.lines)),
    });
  });
}
