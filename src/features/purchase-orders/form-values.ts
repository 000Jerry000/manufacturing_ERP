import "server-only";
import { toLineValues } from "@/features/lookup/line-values";
import { toProductionOrderOption, toPurchaseItemOption } from "@/features/lookup/options";
import type { PurchaseOrderDetail } from "@/features/purchase-orders/queries";
import type { PurchaseOrderFormValues } from "@/features/purchase-orders/schema";
import { toIsoDate } from "@/lib/format";

export function purchaseOrderFormProps(order: PurchaseOrderDetail) {
  const { supplier } = order;
  const defaultValues: PurchaseOrderFormValues = {
    type: order.type,
    supplierId: order.supplierId,
    orderDate: toIsoDate(order.orderDate),
    productionOrderId: order.productionOrderId ?? "",
    deliveryPlace: order.deliveryPlace,
    suppliedItems: order.suppliedItems,
    workInstructions: order.workInstructions,
    notes: order.notes,
    internalNotes: order.internalNotes,
    lines: order.lines.map((line) => ({
      ...toLineValues(line),
      operationId: line.operationId ?? "",
      requestLineId: line.requestLineId ?? "",
    })) as PurchaseOrderFormValues["lines"],
  };
  return {
    defaultValues,
    productionOrder: order.productionOrder && toProductionOrderOption(order.productionOrder),
    supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
    items: order.lines.flatMap(({ item }) =>
      item?.material ? [toPurchaseItemOption({ ...item.material, item })] : [],
    ),
  };
}
