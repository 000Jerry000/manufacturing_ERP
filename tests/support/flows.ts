import { randomUUID } from "node:crypto";
import { loadCalendar } from "@/features/calendar/service";
import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { createGoodsReceipt } from "@/features/goods-receipts/service";
import { getPositions } from "@/features/inventory/positions";
import { adjustStock } from "@/features/inventory/service";
import { createInvoicesSchema } from "@/features/invoices/schema";
import { createInvoices } from "@/features/invoices/service";
import { paymentSchema } from "@/features/payments/schema";
import { createPayment } from "@/features/payments/service";
import { productionPlanSchema } from "@/features/production/schema";
import * as production from "@/features/production/service";
import { purchaseOrderSchema } from "@/features/purchase-orders/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import * as orders from "@/features/sales-orders/service";
import { shipmentSchema } from "@/features/shipments/schema";
import { createShipment } from "@/features/shipments/service";
import type { Prisma } from "@/generated/prisma/client";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, formatTime } from "@/lib/format";
import { addCalendarDays, timeOn } from "@/lib/work-calendar";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { contextFor, customerByCode, itemByCode } from "./actors";

/** 複数の結合テストで使う、業務の流れの準備 */

export const sales = await contextFor("sales");
export const planner = await contextFor("production");
export const buyer = await contextFor("purchasing");
export const warehouse = await contextFor("warehouse");
export const management = await contextFor("management");
export const accounting = await contextFor("accounting");
export const today = businessToday();
export const materialWarehouse = await db.warehouse.findUniqueOrThrow({ where: { code: "W01" } });
export const productWarehouse = await db.warehouse.findUniqueOrThrow({ where: { code: "W02" } });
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

type OrderLine = {
  product: string;
  quantity: string;
  unitPrice?: string;
  discountRate?: string;
  taxRate?: "0" | "8" | "10";
};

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
        discountRate: line.discountRate ?? "",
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
    departmentId: "",
    managerId: "",
    notes: "",
  });

/** 過去の日付の作業も登録できるように、40 日前に発行したことにする */
export async function releasedPlan(itemId: string, quantity: string, lineId = "") {
  const { id } = await production.createProductionOrder(planner, planInput(itemId, quantity, lineId));
  const releasedAt = timeOn(addCalendarDays(today, -40), "08:00");
  await production.releaseProductionOrder({ ...planner, now: releasedAt }, await planTarget(id));
  return id;
}

export const employeeIdOf = async (context: typeof planner) =>
  (await db.user.findUniqueOrThrow({ where: { id: context.actor.id } })).employeeId!;

/** 同じ人の作業は時間が重なると登録できないため、過去の記録のあとに続く、空いた時間を返す */
export async function workSlot(employeeId: string, minutes: number) {
  const last = await db.workLog.findFirst({
    where: { employeeId, cancelledAt: null, endedAt: { lt: timeOn(addCalendarDays(today, -2), "00:00") } },
    orderBy: { endedAt: "desc" },
  });
  const startedAt = last?.endedAt ?? timeOn(addCalendarDays(today, -39), "08:00");
  return {
    workDate: businessToday(startedAt),
    startTime: formatTime(startedAt),
    endTime: formatTime(new Date(startedAt.getTime() + minutes * 60_000)),
    breakMinutes: "0",
  };
}

/** 材料を標準仕入先に発注する。発注書は作成中のまま */
export async function orderMaterial(itemId: string, quantity: string, unitPrice?: string) {
  const { item, ...material } = await db.material.findUniqueOrThrow({ where: { itemId }, include: { item: true } });
  return purchasing.createPurchaseOrder(
    buyer,
    purchaseOrderSchema.parse({
      type: "MATERIAL",
      supplierId: material.defaultSupplierId,
      orderDate: today,
      deliveryPlace: "",
      notes: "",
      internalNotes: "",
      lines: [
        {
          ...EMPTY_LINE,
          itemId,
          quantity,
          unit: item.unit,
          unitPrice: unitPrice ?? item.standardCost.toString(),
          dueDate: (await loadCalendar(db)).shift(today, item.leadTimeDays),
        },
      ],
    }),
  );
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
      orderVersion: order.version,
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

// ---- 出荷から入金まで --------------------------------------

export const stockProduct = async (code: string) =>
  adjustStock(warehouse, {
    itemId: (await itemByCode(code)).id,
    warehouseId: productWarehouse.id,
    direction: "IN",
    quantity: "5000",
    movedOn: today,
    reason: "結合テストの準備",
  });

/** ほかのテストと売掛金が混ざらないよう、テストごとに得意先を作る */
export async function newCustomer(data: Partial<Prisma.CustomerUncheckedCreateInput> = {}) {
  const base = await customerByCode("C0003");
  return db.customer.create({
    data: {
      ...base,
      id: undefined,
      code: `T-${randomUUID().slice(0, 8)}`,
      creditLimit: null,
      closingDay: 31,
      paymentMonthOffset: 1,
      paymentDay: 31,
      ...data,
    },
  });
}

type ShippableOrder = { orderId: string; lineIds: string[] };

export const shipmentInput = async (order: ShippableOrder, quantities: string[], values: object = {}) =>
  shipmentSchema.parse({
    salesOrderId: order.orderId,
    orderVersion: (await db.salesOrder.findUniqueOrThrow({ where: { id: order.orderId } })).version,
    warehouseId: productWarehouse.id,
    shippedOn: today,
    deliveryPlace: "",
    carrier: "架空運輸",
    trackingNumber: "",
    notes: "",
    reservedReason: "",
    lines: order.lineIds.map((salesOrderLineId, index) => ({ salesOrderLineId, quantity: quantities[index] ?? "" })),
    ...values,
  });

export const ship = async (order: ShippableOrder, quantities: string[], shippedOn = today) =>
  createShipment(warehouse, await shipmentInput(order, quantities, { shippedOn }));

export const bill = async (customerId: string, closingDate: string) =>
  (
    await createInvoices(
      accounting,
      createInvoicesSchema.parse({ issueDate: today, notes: "", targets: [{ customerId, closingDate }] }),
    )
  )[0]!.id;

export const pay = (
  customerId: string,
  amount: string,
  allocations: [invoiceId: string, amount: string][],
  feeAmount = "",
) =>
  createPayment(
    accounting,
    paymentSchema.parse({
      customerId,
      receivedOn: today,
      method: "TRANSFER",
      amount,
      feeAmount,
      payerName: "",
      notes: "",
      allocations: allocations.map(([invoiceId, value]) => ({ invoiceId, amount: value })),
    }),
  );
