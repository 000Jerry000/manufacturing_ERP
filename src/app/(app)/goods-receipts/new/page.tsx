import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { GoodsReceiptForm } from "@/features/goods-receipts/goods-receipt-form";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { businessToday, formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";
import { defaultWarehouse } from "@/server/stock";

export const metadata: Metadata = { title: "入荷の登録" };

export default async function NewGoodsReceiptPage({ searchParams }: PageProps<"/goods-receipts/new">) {
  await requirePermission("goodsReceipts.edit");
  const orderId = z.uuid().safeParse((await searchParams).order);
  const order = orderId.success ? await getPurchaseOrder(orderId.data) : null;
  if (order?.status !== "ORDERED") redirect("/goods-receipts/expected");

  const warehouses = await listActiveWarehouses();
  const warehouse = await defaultWarehouse(db, "MATERIAL");
  const lines = order.lines
    .filter((line) => line.receivedQuantity.lt(line.quantity))
    .map((line) => ({
      id: line.id,
      name: line.name,
      specification: line.specification,
      unit: line.unit,
      ordered: line.quantity.toString(),
      remaining: line.quantity.sub(line.receivedQuantity).toString(),
      dueDate: formatDate(line.dueDate),
      locations: Object.fromEntries(
        (line.item?.locations ?? []).map((row) => [row.warehouseId, row.location.code]),
      ),
    }));

  return (
    <>
      <PageHeader
        title="入荷の登録"
        description={`発注 ${order.number}(${order.supplier.name})`}
        trail={[{ label: "入荷・検収", href: "/goods-receipts" }]}
      />
      <GoodsReceiptForm
        lines={lines}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        isSubcontract={order.type === "SUBCONTRACT"}
        defaultValues={{
          purchaseOrderId: order.id,
          orderVersion: order.version,
          warehouseId: warehouse.id,
          receiptDate: businessToday(),
          deliveryNoteNumber: "",
          notes: "",
          lines: lines.map((line) => ({
            purchaseOrderLineId: line.id,
            deliveredQuantity: line.remaining,
            rejectedQuantity: "0",
            rejectReason: "",
          })),
        }}
      />
    </>
  );
}
