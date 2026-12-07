import "server-only";
import type { RoutingInput } from "@/features/products/schema";
import type { Prisma } from "@/generated/prisma/client";
import { diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";

export const routingStepInclude = { process: true } satisfies Prisma.RoutingStepInclude;
export type RoutingStepRow = Prisma.RoutingStepGetPayload<{ include: typeof routingStepInclude }>;

export async function listRoutingSteps(tx: Prisma.TransactionClient, productId: string) {
  return tx.routingStep.findMany({
    where: { productId },
    orderBy: { sequence: "asc" },
    include: routingStepInclude,
  });
}

const describeRouting = (steps: RoutingStepRow[]) =>
  Object.fromEntries(
    steps.map((step) => [
      `工程${step.sequence}`,
      step.process.isOutsourced
        ? `${step.process.name} / 外注 ${step.outsourceUnitPrice}円、${step.outsourceDays}日`
        : `${step.process.name} / 段取り ${step.setupMinutes}分、加工 ${step.runMinutes}分`,
    ]),
  );

export async function updateRouting(
  context: ServiceContext,
  productId: string,
  version: number,
  { steps }: RoutingInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "items", productId, version);
    const product = await tx.product.findUnique({ where: { itemId: productId }, include: { item: true } });
    if (!product) throw new BusinessError("対象の製品が見つかりません。");
    const before = await listRoutingSteps(tx, productId);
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
        productId,
        sequence: index + 1,
      };
    });
    await tx.routingStep.deleteMany({ where: { productId } });
    await tx.routingStep.createMany({ data });
    await tx.item.update({ where: { id: productId }, data: { version: { increment: 1 } } });

    const beforeText = describeRouting(before);
    const afterText = describeRouting(await listRoutingSteps(tx, productId));
    const changes = diffDescriptions(beforeText, withRemovedLabels(beforeText, afterText));
    if (Object.keys(changes).length === 0) return;
    const label = `${product.item.code} ${product.item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "product",
      entityId: productId,
      entityLabel: label,
      summary: `製品「${label}」の工程を変更しました(${steps.length}工程)`,
      changes,
    });
  });
}
