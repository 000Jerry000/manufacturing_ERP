import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { toPurchaseItemOption } from "@/features/lookup/options";
import { PurchaseOrderForm } from "@/features/purchase-orders/purchase-order-form";
import { getCompanySetting } from "@/features/settings/service";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "発注の登録" };

export default async function NewPurchaseOrderPage({ searchParams }: PageProps<"/purchase-orders/new">) {
  await requirePermission("purchaseOrders.edit");
  const params = await searchParams;
  const supplierId = z.uuid().safeParse(params.supplier);
  const itemId = z.uuid().safeParse(params.item);

  const company = await getCompanySetting();
  const material = itemId.success
    ? await db.material.findFirst({
        where: { itemId: itemId.data, item: { isActive: true } },
        include: { item: true, defaultSupplier: true },
      })
    : null;
  const found = supplierId.success
    ? await db.supplier.findUnique({ where: { id: supplierId.data } })
    : material?.defaultSupplier;
  const supplier = found?.isActive ? { id: found.id, code: found.code, name: found.name } : null;
  const item = material && toPurchaseItemOption(material);

  return (
    <>
      <PageHeader
        title="発注の登録"
        trail={[{ label: "購買管理" }, { label: "発注", href: "/purchase-orders" }]}
      />
      <PurchaseOrderForm
        supplier={supplier}
        items={item ? [item] : []}
        defaultValues={{
          type: "MATERIAL",
          supplierId: supplier?.id ?? "",
          orderDate: businessToday(),
          deliveryPlace: company.address,
          notes: "",
          internalNotes: "",
          lines: [
            {
              ...EMPTY_LINE,
              unit: "個" as const,
              ...(item && {
                itemId: item.id,
                name: item.name,
                specification: item.specification,
                unit: item.unit as "個",
                unitPrice: item.unitPrice,
                quantity: material.orderLot.isZero() ? "1" : material.orderLot.toString(),
              }),
            },
          ],
        }}
      />
    </>
  );
}
