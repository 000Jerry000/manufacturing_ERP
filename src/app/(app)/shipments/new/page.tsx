import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { ShipmentForm } from "@/features/shipments/shipment-form";
import { businessToday, formatDate } from "@/lib/format";
import { Decimal } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";
import { defaultWarehouse } from "@/server/stock";

export const metadata: Metadata = { title: "出荷の登録" };

export default async function NewShipmentPage({ searchParams }: PageProps<"/shipments/new">) {
  await requirePermission("shipments.edit");
  const orderId = z.uuid().safeParse((await searchParams).order);
  const order = orderId.success ? await getSalesOrder(orderId.data) : null;
  if (order?.status !== "CONFIRMED") redirect("/shipments/waiting");

  const open = order.lines.filter((line) => line.shippedQuantity.lt(line.quantity));
  const [warehouses, warehouse, balances] = await Promise.all([
    listActiveWarehouses(),
    defaultWarehouse(db, "PRODUCT"),
    db.stockBalance.findMany({ where: { itemId: { in: open.map((line) => line.itemId) } } }),
  ]);
  const lines = open.map((line) => ({
    id: line.id,
    code: line.item.code,
    name: line.name,
    specification: line.specification,
    unit: line.unit,
    dueDate: formatDate(line.dueDate),
    remaining: line.quantity.sub(line.shippedQuantity).toString(),
    stocks: Object.fromEntries(
      balances.filter((row) => row.itemId === line.itemId).map((row) => [row.warehouseId, row.quantity.toString()]),
    ),
  }));

  return (
    <>
      <PageHeader
        title="出荷の登録"
        description={`受注 ${order.number} ${order.subject}(${order.customer.name})`}
        trail={[{ label: "販売管理" }, { label: "出荷", href: "/shipments" }]}
      />
      <ShipmentForm
        lines={lines}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        defaultValues={{
          salesOrderId: order.id,
          warehouseId: warehouse.id,
          shippedOn: businessToday(),
          deliveryPlace: order.deliveryPlace,
          carrier: "",
          trackingNumber: "",
          notes: "",
          // 在庫が足りない明細は、出荷できる数までを初期値にする
          lines: lines.map((line) => {
            const quantity = Decimal.min(line.remaining, line.stocks[warehouse.id] ?? 0);
            return { salesOrderLineId: line.id, quantity: quantity.isZero() ? "" : quantity.toString() };
          }),
        }}
      />
    </>
  );
}
