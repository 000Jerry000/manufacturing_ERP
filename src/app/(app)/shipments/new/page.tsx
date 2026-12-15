import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { listReservations } from "@/features/inventory/order-reservations";
import { saleableOf } from "@/features/sales-orders/progress";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { ShipmentForm } from "@/features/shipments/shipment-form";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { Decimal, sum } from "@/lib/money";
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
  const itemIds = open.map((line) => line.itemId);
  const [warehouses, warehouse, balances, lots, reservations] = await Promise.all([
    listActiveWarehouses(),
    defaultWarehouse(db, "PRODUCT"),
    db.stockBalance.findMany({ where: { itemId: { in: itemIds } } }),
    db.lotBalance.findMany({
      where: { quantity: { gt: 0 }, lot: { itemId: { in: itemIds } } },
      include: { lot: true },
      orderBy: [{ lot: { producedOn: "asc" } }, { lot: { number: "asc" } }],
    }),
    listReservations(db, itemIds, { exceptOrderId: order.id }),
  ]);
  // 在庫と連動しない受注では、在庫の代わりに、完成してまだ出荷していない数を示す
  const usesStock = (line: (typeof open)[number]) => order.linksInventory || line.fromStock;
  const lines = open.map((line) => ({
    usesStock: usesStock(line),
    id: line.id,
    code: line.item.code,
    name: line.name,
    specification: line.specification,
    unit: line.unit,
    dueDate: formatDate(line.dueDate),
    remaining: line.quantity.sub(line.shippedQuantity).toString(),
    reserved: usesStock(line)
      ? sum(reservations.filter((row) => row.itemId === line.itemId).map((row) => row.quantity)).toString()
      : "0",
    stocks: Object.fromEntries(
      usesStock(line)
        ? balances.filter((row) => row.itemId === line.itemId).map((row) => [row.warehouseId, row.quantity.toString()])
        : warehouses.map((row) => [row.id, saleableOf(line).toString()]),
    ),
    lots: Object.fromEntries(
      [...Map.groupBy(lots.filter((row) => usesStock(line) && row.lot.itemId === line.itemId), (row) => row.warehouseId)].map(
        ([warehouseId, rows]) => [
          warehouseId,
          rows.map((row) => ({
            value: row.lotId,
            label: `${row.lot.number}(在庫 ${formatDecimal(row.quantity)}${line.unit})`,
          })),
        ],
      ),
    ),
  }));

  return (
    <>
      <PageHeader
        title="出荷の登録"
        description={`受注 ${order.number} ${order.subject}(${order.customer.name})`}
        trail={[{ label: "出荷", href: "/shipments" }]}
      />
      <ShipmentForm
        lines={lines}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        defaultValues={{
          salesOrderId: order.id,
          orderVersion: order.version,
          warehouseId: warehouse.id,
          shippedOn: businessToday(),
          deliveryPlace: order.deliveryPlace,
          carrier: "",
          trackingNumber: "",
          notes: "",
          reservedReason: "",
          // 在庫が足りない明細は、ほかの受注の分を除いて、出荷できる数までを初期値にする
          lines: lines.map((line) => {
            const free = Decimal.max(sum(Object.values(line.stocks)).sub(line.reserved), 0);
            const quantity = Decimal.min(line.remaining, line.stocks[warehouse.id] ?? 0, free);
            return {
              salesOrderLineId: line.id,
              lotId: NOT_SELECTED,
              quantity: quantity.isZero() ? "" : quantity.toString(),
            };
          }),
        }}
      />
    </>
  );
}
