import "server-only";
import { type RoutingStepRow, getCurrentRouting } from "@/features/products/queries";
import type { RoutingInput } from "@/features/products/schema";
import { diffDescriptions } from "@/lib/audit";
import { toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";

const describeRouting = (steps: RoutingStepRow[]) =>
  Object.fromEntries(
    steps.map((step) => [
      `工程${step.sequence}`,
      step.process.isOutsourced
        ? `${step.process.name} / 外注 ${step.outsourceUnitPrice}円、${step.outsourceDays}日`
        : `${step.process.name} / 段取り ${step.setupMinutes}分、加工 ${step.runMinutes}分`,
    ]),
  );

type StepContent = Pick<RoutingStepRow, "processId" | "outsourceDays" | "notes"> &
  Record<"setupMinutes" | "runMinutes" | "outsourceUnitPrice", { toString(): string }>;

/** 並び順を含めて、工程の内容が同じかどうか */
const routingKey = (steps: StepContent[]) =>
  JSON.stringify(
    steps.map((step) => [
      step.processId,
      ...[step.setupMinutes, step.runMinutes, step.outsourceUnitPrice].map((value) => toDecimal(value.toString()).toString()),
      step.outsourceDays,
      step.notes,
    ]),
  );

/**
 * 製品の工程の、新しい版を作る。前の版は、その工程で計画した製造指示のために残す。
 * 作った版の番号を返す。内容が同じで、版を作らなかったときは null。
 */
export async function updateRouting(
  context: ServiceContext,
  productId: string,
  version: number,
  { notes, steps }: RoutingInput,
): Promise<{ revision: number | null }> {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "items", productId, version);
    const product = await tx.product.findUnique({ where: { itemId: productId }, include: { item: true } });
    if (!product) throw new BusinessError("対象の製品が見つかりません。");
    const current = await getCurrentRouting(tx, productId);
    const before = current?.steps ?? [];
    const processes = await tx.process.findMany({ where: { id: { in: steps.map((step) => step.processId) } } });
    const data = steps.map((step, index) => {
      const process = processes.find((row) => row.id === step.processId);
      if (!process || (!process.isActive && !before.some((row) => row.processId === process.id))) {
        const message = "使用中の工程を選択してください";
        throw new BusinessError(`${index + 1}行目: ${message}。`, { [`steps.${index}.processId`]: message });
      }
      // 社内と外注で使わない項目は 0 にそろえる
      return {
        ...step,
        ...(process.isOutsourced
          ? { setupMinutes: "0", runMinutes: "0" }
          : { outsourceUnitPrice: "0", outsourceDays: 0 }),
        sequence: index + 1,
      };
    });
    if (routingKey(before) === routingKey(data)) return { revision: null };

    if (current) await tx.routing.update({ where: { id: current.id }, data: { isCurrent: false } });
    const { _max: latest } = await tx.routing.aggregate({ where: { productId }, _max: { revision: true } });
    const revision = (latest.revision ?? 0) + 1;
    await tx.routing.create({
      data: {
        productId,
        revision,
        notes,
        createdById: context.actor?.id,
        createdAt: context.now,
        steps: { create: data },
      },
    });
    await tx.item.update({ where: { id: productId }, data: { version: { increment: 1 } } });

    const beforeText = describeRouting(before);
    const afterText = describeRouting((await getCurrentRouting(tx, productId))!.steps);
    const label = `${product.item.code} ${product.item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: productId,
      entityLabel: label,
      summary: `製品「${label}」の工程を変更しました(第${revision}版、${steps.length}工程)`,
      changes: {
        ...diffDescriptions(beforeText, withRemovedLabels(beforeText, afterText)),
        ...(notes && { 変更の理由: { before: "", after: notes } }),
      },
    });
    return { revision };
  });
}
