import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { createGoodsReceipt } from "@/features/goods-receipts/service";
import { getPositions } from "@/features/inventory/positions";
import { productionPlanSchema } from "@/features/production/schema";
import * as production from "@/features/production/service";
import * as purchasing from "@/features/purchase-orders/service";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import * as orders from "@/features/sales-orders/service";
import { businessToday } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { contextFor, customerByCode, itemByCode } from "./actors";

/** 複数の結合テストで使う、業務の流れの準備 */

export const sales = await contextFor("sales");
export const planner = await contextFor("production");
export const buyer = await contextFor("purchasing");
export const warehouse = await contextFor("warehouse");
export const management = await contextFor("management");
export const today = businessToday();
export const materialWarehouse = await db.warehouse.findUniqueOrThrow({ where: { code: "W01" } });
export const secondWarehouse = await db.warehouse.findUniqueOrThrow({ where: { code: "W03" } });

export const positionOf = async (itemId: string) => (await getPositions(db, { itemIds: [itemId] }))[0]!;
export const planTarget = async (id: string) => {
  const { version } = await db.productionOrder.findUniqueOrThrow({ where: { id } });
  return { id, version };
};
export const purchaseTarget = async (id: string) => {
  const { version } = await db.purchaseOrder.findUniqueOrThrow({ where: { id } });
  return { id, version };
};
export const receiptTarget = async (id: string) => {
  const { version } = await db.goodsReceipt.findUniqueOrThrow({ where: { id } });
  return { id, version };
};

/** 確定した受注を作り、その明細の ID を返す */
export async function confirmedOrder(productCode: string, customerCode: string, quantity: string) {
  const item = await itemByCode(productCode);
  const { id } = await orders.createSalesOrder(
    sales,
    salesOrderSchema.parse({
      customerId: (await customerByCode(customerCode)).id,
      quotationId: "",
      customerOrderNumber: "",
      salesRepId: "",
      subject: "生産の試験",
      orderDate: today,
      deliveryPlace: "",
      notes: "",
      internalNotes: "",
      lines: [
        {
          itemId: item.id,
          name: "",
          specification: "",
          quantity,
          unit: item.unit,
          unitPrice: "100",
          taxRate: "10",
          dueDate: addCalendarDays(today, 60),
          notes: "",
        },
      ],
    }),
  );
  const order = await db.salesOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  await orders.confirmSalesOrder(sales, { id, version: order.version });
  return { orderId: id, lineId: order.lines[0]!.id, itemId: item.id };
}

export const planInput = (itemId: string, quantity: string, salesOrderLineId = "") =>
  productionPlanSchema.parse({
    itemId,
    salesOrderLineId,
    quantity,
    dueDate: addCalendarDays(today, 55),
    schedule: "BACKWARD",
    baseDate: addCalendarDays(today, 55),
    priority: "NORMAL",
    notes: "",
  });

export async function releasedPlan(itemId: string, quantity: string, lineId = "") {
  const { id } = await production.createProductionOrder(planner, planInput(itemId, quantity, lineId));
  await production.releaseProductionOrder(planner, await planTarget(id));
  return id;
}

export async function approve(id: string) {
  await purchasing.requestPurchaseOrderApproval(buyer, await purchaseTarget(id));
  await purchasing.approvePurchaseOrder(management, await purchaseTarget(id));
}

/** 発注の 1 行目を入荷する */
export async function receive(
  orderId: string,
  delivered: string,
  rejected = "0",
  context: ServiceContext = warehouse,
) {
  const order = await db.purchaseOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });
  return createGoodsReceipt(
    context,
    goodsReceiptSchema.parse({
      purchaseOrderId: orderId,
      warehouseId: materialWarehouse.id,
      receiptDate: today,
      deliveryNoteNumber: "",
      notes: "",
      lines: [
        {
          purchaseOrderLineId: order.lines[0]!.id,
          deliveredQuantity: delivered,
          rejectedQuantity: rejected,
          rejectReason: rejected === "0" ? "" : "きず",
        },
      ],
    }),
  );
}
