import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { getGoodsReceipt } from "@/features/goods-receipts/queries";
import { listWarehouses } from "@/features/inventory/queries";
import { PurchaseReturnForm } from "@/features/purchase-returns/purchase-return-form";
import { returnableQuantityOf } from "@/features/purchase-returns/queries";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "返品の登録" };

export default async function NewPurchaseReturnPage({ searchParams }: PageProps<"/goods-receipts/returns/new">) {
  await requirePermission("goodsReceipts.edit");
  const receiptId = z.uuid().safeParse((await searchParams).receipt);
  const receipt = receiptId.success ? await getGoodsReceipt(receiptId.data) : null;
  if (!receipt || receipt.cancelledAt) redirect("/goods-receipts");

  const lines = receipt.lines.flatMap((line) => {
    const { item, ...ordered } = line.purchaseOrderLine;
    const returnable = returnableQuantityOf(line);
    if (!item || returnable.lte(0)) return [];
    return [
      {
        id: line.id,
        code: item.code,
        name: ordered.name,
        specification: ordered.specification,
        unit: ordered.unit,
        accepted: line.acceptedQuantity.toString(),
        returnable: returnable.toString(),
      },
    ];
  });
  if (lines.length === 0) redirect(`/goods-receipts/${receipt.id}`);
  const warehouses = await listWarehouses();

  return (
    <>
      <PageHeader
        title="返品の登録"
        description={`入荷 ${receipt.number}(${receipt.supplier.name})`}
        trail={[
          { label: "入荷・検収", href: "/goods-receipts" },
          { label: receipt.number, href: `/goods-receipts/${receipt.id}` },
        ]}
      />
      <PurchaseReturnForm
        lines={lines}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        defaultValues={{
          goodsReceiptId: receipt.id,
          receiptVersion: receipt.version,
          warehouseId: receipt.warehouseId,
          returnDate: businessToday(),
          reason: "",
          handling: "REPLACE",
          notes: "",
          lines: lines.map((line) => ({ goodsReceiptLineId: line.id, quantity: "" })),
        }}
      />
    </>
  );
}
