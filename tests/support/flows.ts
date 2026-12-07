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

type OrderLine = { product: string; quantity: string; unitPrice?: string; taxRate?: "0" | "8" | "10" };

/** 確定した受注を作り、明細の ID を行の順に返す */
export async function confirmSalesOrder(customerId: string, lines: OrderLine[], orderDate = today) {
  const items = await Promise.all(lines.map((line) => itemByCode(line.product)));
  const { id } = await orders.createSalesOrder(
    sales,
    salesOrderSchema.parse({
      customerId,
      quotationId: "",
      customerOrderNumber: "",
      salesRepId: "",
      subject: "結合テストの受注",
      orderDate,
      deliveryPlace: "",
      notes: "",
      internalNotes: "",
      lines: lines.map((line, index) => ({
        itemId: items[index]!.id,
        name: "",
        specification: "",
        quantity: line.quantity,
        unit: items[index]!.unit,
        unitPrice: line.unitPrice ?? "100",
        taxRate: line.taxRate ?? "10",
        dueDate: addCalendarDays(today, 60),
        notes: "",
      })),
    }),
  );
  await orders.confirmSalesOrder(sales, { id, version: 1 });
  const rows = await db.salesOrderLine.findMany({ where: { salesOrderId: id }, orderBy: { lineNumber: "asc" } });
  return { orderId: id, lineIds: rows.map((row) => row.id), itemIds: rows.map((row) => row.itemId) };
}

/** 1 行だけの受注 */
export async function confirmedOrder(productCode: string, customerCode: string, quantity: string) {
  const customer = await customerByCode(customerCode);
  const order = await confirmSalesOrder(customer.id, [{ product: productCode, quantity }]);
  return { orderId: order.orderId, lineId: order.lineIds[0]!, itemId: order.itemIds[0]! };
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
