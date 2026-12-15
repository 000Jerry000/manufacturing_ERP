import type { Metadata } from "next";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { toProductionOrderOption, toPurchaseItemOption } from "@/features/lookup/options";
import { PurchaseOrderForm } from "@/features/purchase-orders/purchase-order-form";
import { materialsToOrder } from "@/features/purchase-orders/queries";
import type { PurchaseOrderFormValues } from "@/features/purchase-orders/schema";
import { getCompanySetting } from "@/features/settings/service";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "発注の登録" };

export default async function NewPurchaseOrderPage({ searchParams }: PageProps<"/purchase-orders/new">) {
  await requirePermission("purchaseOrders.edit");
  const params = await searchParams;
  const idOf = (value: unknown) => z.uuid().safeParse(value).data;
  const supplierId = idOf(params.supplier);
  const itemId = idOf(params.item);
  const productionOrderId = idOf(params.productionOrder);

  const today = businessToday();
  const company = await getCompanySetting();
  const production = productionOrderId ? await materialsToOrder(productionOrderId) : null;
  const materials = production
    ? production.materials
    : itemId
      ? await db.material.findMany({
          where: { itemId, item: { isActive: true } },
          include: { item: true, defaultSupplier: true },
        })
      : [];
  const given = supplierId ? await db.supplier.findUnique({ where: { id: supplierId } }) : null;
  const supplier = [given, ...materials.map((row) => row.defaultSupplier)].find((row) => row?.isActive);
  // 発注書は仕入先ごとに作るため、ほかの仕入先から買う材料は、次の発注に回す
  const isFromSupplier = (row: (typeof materials)[number]) =>
    !production || !row.defaultSupplier?.isActive || row.defaultSupplierId === supplier?.id;
  const chosen = materials.filter(isFromSupplier);
  const rest = materials.filter((row) => !isFromSupplier(row));
  const start = production && toIsoDate(production.order.plannedStart);

  const lineOf = (material: (typeof materials)[number]) => {
    const item = toPurchaseItemOption(material);
    const lot = material.orderLot.isZero() ? "1" : material.orderLot.toString();
    return {
      ...EMPTY_LINE,
      itemId: item.id,
      name: item.name,
      specification: item.specification,
      unit: item.unit,
      unitPrice: item.unitPrice,
      quantity: production ? production.quantityOf(item.id) : lot,
      ...(start && { dueDate: start > today ? start : today }),
    };
  };

  return (
    <>
      <PageHeader title="発注の登録" trail={[{ label: "発注", href: "/purchase-orders" }]} />
      {production && rest.length > 0 && (
        <Notice>
          {`注文書は仕入先ごとに作ります。ほかの仕入先から買う材料(${rest.map((row) => row.item.name).join("、")})は、この発注を登録したあとに、指示書の「材料・部品を発注」からもう一度登録してください。`}
        </Notice>
      )}
      <PurchaseOrderForm
        supplier={supplier ? { id: supplier.id, code: supplier.code, name: supplier.name } : null}
        productionOrder={production && toProductionOrderOption(production.order)}
        items={chosen.map((row) => toPurchaseItemOption(row))}
        defaultValues={{
          type: "MATERIAL",
          supplierId: supplier?.id ?? "",
          orderDate: today,
          productionOrderId: production?.order.id ?? "",
          deliveryPlace: company.address,
          suppliedItems: "",
          workInstructions: "",
          notes: "",
          internalNotes: "",
          lines: (chosen.length > 0
            ? chosen.map(lineOf)
            : [{ ...EMPTY_LINE, unit: "個" }]) as PurchaseOrderFormValues["lines"],
        }}
      />
    </>
  );
}
