import "server-only";
import { calculateActualCosts } from "@/features/costs/queries";
import { totalCost } from "@/features/production/cost";
import type { Prisma } from "@/generated/prisma/client";
import { type ServiceContext, nowOf } from "@/server/context";

/**
 * 製造指示の完成か中止と同じトランザクションで、実際原価を確定する。
 * 確定した値は変更できない。完成を取り消したときは無効にし、もう一度完成したときに新しく確定する。
 */
export async function confirmProductionCost(tx: Prisma.TransactionClient, context: ServiceContext, orderId: string) {
  const order = await tx.productionOrder.findUniqueOrThrow({ where: { id: orderId }, include: { item: true } });
  const actual = (await calculateActualCosts(tx, [orderId])).get(orderId)!;
  await tx.productionCost.create({
    data: {
      productionOrderId: orderId,
      materialCost: actual.material.toString(),
      laborCost: actual.labor.toString(),
      overheadCost: actual.overhead.toString(),
      outsourcingCost: actual.outsourcing.toString(),
      totalCost: totalCost(actual).toString(),
      completedQuantity: order.completedQuantity,
      standardCost: order.item.standardCost,
      confirmedAt: nowOf(context),
      confirmedById: context.actor?.id ?? null,
      createdAt: context.now,
    },
  });
}

export async function cancelProductionCost(tx: Prisma.TransactionClient, context: ServiceContext, orderId: string) {
  await tx.productionCost.updateMany({
    where: { productionOrderId: orderId, cancelledAt: null },
    data: { cancelledAt: nowOf(context) },
  });
}
