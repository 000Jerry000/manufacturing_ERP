import "server-only";
import { z } from "zod";
import { STOCKED_PURCHASE } from "@/features/inventory/positions";
import type { InspectionType } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { defaultWarehouse } from "@/server/stock";

export type InspectionSubject = {
  type: InspectionType;
  targetId: string;
  itemId: string;
  /** 工程内検査の工程 */
  processId: string | null;
  unit: string;
  available: string;
  warehouseId: string;
  description: string;
  cancelHref: string;
};

const idOf = (value: unknown) => z.uuid().safeParse(value).data;

/** 登録画面の URL から、検査の対象を決める。登録できない対象なら null */
export async function findInspectionSubject(query: {
  order?: unknown;
  operation?: unknown;
  receipt?: unknown;
}): Promise<InspectionSubject | null> {
  const orderId = idOf(query.order);
  if (orderId) {
    const order = await db.productionOrder.findFirst({
      where: {
        id: orderId,
        status: "INSPECTION",
        inspections: { none: { type: "FINAL", status: { not: "CANCELLED" } } },
      },
      include: { item: true, operations: { orderBy: { sequence: "desc" }, take: 1 } },
    });
    return (
      order && {
        type: "FINAL",
        targetId: order.id,
        itemId: order.itemId,
        processId: null,
        unit: order.item.unit,
        available: order.operations[0]!.goodQuantity.toString(),
        warehouseId: (await defaultWarehouse(db, "PRODUCT")).id,
        description: `${order.number} ${order.item.code} ${order.item.name}`,
        cancelHref: `/production-orders/${order.id}`,
      }
    );
  }

  const operationId = idOf(query.operation);
  if (operationId) {
    const operation = await db.productionOrderOperation.findFirst({
      where: { id: operationId, goodQuantity: { gt: 0 }, productionOrder: { status: { in: ["IN_PROGRESS", "INSPECTION"] } } },
      include: { process: true, productionOrder: { include: { item: true } } },
    });
    return (
      operation && {
        type: "IN_PROCESS",
        targetId: operation.id,
        itemId: operation.productionOrder.itemId,
        processId: operation.processId,
        unit: operation.productionOrder.item.unit,
        available: operation.goodQuantity.toString(),
        warehouseId: "",
        description: `${operation.productionOrder.number} ${operation.productionOrder.item.name} / ${operation.process.name}`,
        cancelHref: `/production-orders/${operation.productionOrderId}`,
      }
    );
  }

  const receiptLineId = idOf(query.receipt);
  if (!receiptLineId) return null;
  const line = await db.goodsReceiptLine.findFirst({
    where: {
      id: receiptLineId,
      acceptedQuantity: { gt: 0 },
      goodsReceipt: { cancelledAt: null, purchaseOrder: STOCKED_PURCHASE },
    },
    include: { goodsReceipt: { include: { supplier: true } }, purchaseOrderLine: { include: { item: true } } },
  });
  const item = line?.purchaseOrderLine.item;
  if (!line || !item) return null;
  return {
    type: "RECEIVING",
    targetId: line.id,
    itemId: item.id,
    processId: null,
    unit: item.unit,
    available: line.acceptedQuantity.toString(),
    warehouseId: line.goodsReceipt.warehouseId,
    description: `${line.goodsReceipt.number} ${line.goodsReceipt.supplier.name} / ${item.code} ${item.name}`,
    cancelHref: "/inspections/waiting",
  };
}
